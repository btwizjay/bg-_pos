import { q, tx } from './db';
import { memberNo, rs, pts } from './format';
import { priceBill, settle, receiptNo, variantLabel, cardLabel, CARD_TYPES, variantIdFromShopCode } from './pos-calc';
import { recordPurchase, refreshSpend, PurchaseRefused } from './members';
import { recomputeMember } from './tiers';
import { refreshPoints, spendVerifiedCode, PointsRefused } from './points';
import { readApproval } from './approval';
import { kindSplit } from './reports';

// Point of sale rules (see README, "Point of sale"):
// - The server prices every bill again from the database. The till's own figures are only for display.
// - A bill needs an open shift for the cashier, so every rupee of cash belongs to one drawer count.
// - Points are a way to pay (1 point = Rs 1), checked with the member's SMS code and spent with the bill.
// - A member's bill records a loyalty purchase of what they paid apart from points, so they earn points and
//   move up tiers exactly as when the amount was typed at the Counter.
// - Returns go back against the original bill: never more than was bought, refunded in proportion to what
//   each line cost after discounts. Points that paid for the bill come back as points, the rest as money.

export class PosRefused extends Error {}

const MAX_LINES = 200;

// A SKU as recorded: trimmed, without inner spaces, in capitals, so the same code always groups together.
export function cleanSku(v) {
  return String(v ?? '').trim().replace(/\s+/g, '').toUpperCase().slice(0, 60);
}
const MAX_QTY = 999;

// The POS settings as numbers and flags.
export function posSettings(s) {
  return {
    shopName: s.pos_shop_name || 'Branded Gallery Dept.',
    address: s.pos_address || '',
    phone: s.pos_phone || '',
    vatPct: Math.min(Math.max(Number(s.pos_vat_pct) || 0, 0), 50),
    vatNo: s.pos_vat_no || '',
    footer: s.pos_receipt_footer || '',
    staffMaxDiscountPct: Math.min(Math.max(Number(s.pos_staff_max_discount_pct ?? 10) || 0, 0), 100),
    allowNegativeStock: s.pos_allow_negative_stock !== '',
    quickSale: s.pos_quick_sale_enabled !== '' && s.pos_quick_sale_enabled !== 'false',
  };
}

/* ---------- Shifts ---------- */

export async function openShiftFor(userId) {
  const { rows } = await q('SELECT * FROM shifts WHERE user_id = $1 AND closed_at IS NULL', [userId]);
  return rows[0] || null;
}

export async function openShift({ userId, float }) {
  try {
    const { rows } = await q('INSERT INTO shifts (user_id, opening_float) VALUES ($1,$2) RETURNING *', [userId, float]);
    return rows[0];
  } catch (e) {
    if (e.code === '23505') throw new PosRefused('You already have a shift open on the till.');
    throw e;
  }
}

// Everything a drawer count needs: takings by payment method, returns, cash paid in and out, and the cash
// that should be in the drawer.
export async function shiftSummary(shiftId, db = { query: q }) {
  // One after another: inside a transaction they share one connection, which runs a query at a time.
  const run = async (list) => { const out = []; for (const [sql, params] of list) out.push(await db.query(sql, params)); return out; };
  const [{ rows: shiftRows }, { rows: pay }, { rows: counts }, { rows: moves }, { rows: machines }, { rows: drawer }] = await run([
    ['SELECT s.*, u.name AS user_name FROM shifts s LEFT JOIN users u ON u.id = s.user_id WHERE s.id = $1', [shiftId]],
    [
      `SELECT s.kind, p.method, COALESCE(sum(p.amount), 0)::bigint AS amount
       FROM sales s JOIN sale_payments p ON p.sale_id = s.id
       WHERE s.shift_id = $1 AND s.status = 'DONE' GROUP BY s.kind, p.method`,
      [shiftId]
    ],
    [
      `SELECT count(*) FILTER (WHERE kind = 'SALE' AND status = 'DONE')::int AS sales,
              count(*) FILTER (WHERE kind = 'RETURN' AND status = 'DONE')::int AS returns,
              COALESCE(sum(total) FILTER (WHERE kind = 'SALE' AND status = 'DONE'), 0)::bigint AS sales_total,
              COALESCE(sum(discount) FILTER (WHERE kind = 'SALE' AND status = 'DONE'), 0)::bigint AS discounts,
              COALESCE(sum(total) FILTER (WHERE kind = 'RETURN' AND status = 'DONE'), 0)::bigint AS returns_total,
              COALESCE(sum(vat) FILTER (WHERE kind = 'SALE' AND status = 'DONE'), 0)::bigint
                - COALESCE(sum(vat) FILTER (WHERE kind = 'RETURN' AND status = 'DONE'), 0)::bigint AS vat,
              count(*) FILTER (WHERE status = 'VOID')::int AS voided
       FROM sales WHERE shift_id = $1`,
      [shiftId]
    ],
    [
      `SELECT COALESCE(sum(amount) FILTER (WHERE amount > 0), 0)::bigint AS cash_in,
              COALESCE(-sum(amount) FILTER (WHERE amount < 0), 0)::bigint AS cash_out
       FROM cash_moves WHERE shift_id = $1`,
      [shiftId]
    ],
    [
      `SELECT COALESCE(t.name, 'Card, no machine chosen') AS name, t.sort_order,
              COALESCE(sum(p.amount) FILTER (WHERE s.kind = 'SALE'), 0)::bigint AS sales,
              COALESCE(sum(p.amount) FILTER (WHERE s.kind = 'RETURN'), 0)::bigint AS refunds,
              count(*) FILTER (WHERE s.kind = 'SALE')::int AS slips
       FROM sales s JOIN sale_payments p ON p.sale_id = s.id LEFT JOIN pay_terminals t ON t.id = p.terminal_id
       WHERE s.shift_id = $1 AND s.status = 'DONE' AND p.method = 'CARD'
       GROUP BY t.id, t.name, t.sort_order ORDER BY t.sort_order NULLS LAST, t.name NULLS LAST`,
      [shiftId]
    ],
    [
      `SELECT d.created_at, d.reason, u.name AS by_name FROM drawer_opens d LEFT JOIN users u ON u.id = d.created_by
       WHERE d.shift_id = $1 ORDER BY d.created_at`,
      [shiftId]
    ],
  ]);
  const shift = shiftRows[0];
  if (!shift) return null;
  const by = (kind, method) => Number(pay.find((r) => r.kind === kind && r.method === method)?.amount || 0);
  const methods = ['CASH', 'CARD', 'BANK', 'POINTS'].map((m) => ({ method: m, sales: by('SALE', m), refunds: by('RETURN', m), net: by('SALE', m) - by('RETURN', m) }));
  const c = counts[0];
  const mv = moves[0];
  const cash = methods[0];
  const expected = Number(shift.opening_float) + cash.net + Number(mv.cash_in) - Number(mv.cash_out);
  return {
    shift,
    methods,
    sales: c.sales,
    returns: c.returns,
    voided: c.voided,
    salesTotal: Number(c.sales_total),
    discounts: Number(c.discounts),
    returnsTotal: Number(c.returns_total),
    net: Number(c.sales_total) - Number(c.returns_total),
    vat: Number(c.vat),
    kinds: await kindSplit('WHERE s.shift_id = $1', [shiftId], db),
    machines: machines.map((m) => ({ name: m.name, sales: Number(m.sales), refunds: Number(m.refunds), net: Number(m.sales) - Number(m.refunds), slips: m.slips })),
    drawerOpens: drawer,
    cashIn: Number(mv.cash_in),
    cashOut: Number(mv.cash_out),
    expected,
  };
}

export async function addCashMove({ shiftId, amount, reason, userId }) {
  await q('INSERT INTO cash_moves (shift_id, amount, reason, created_by) VALUES ($1,$2,$3,$4)', [shiftId, amount, reason, userId]);
}

export async function closeShift({ shiftId, userId, counted, note }) {
  return tx(async (db) => {
    const { rows } = await db.query('SELECT * FROM shifts WHERE id = $1 FOR UPDATE', [shiftId]);
    const shift = rows[0];
    if (!shift || shift.closed_at) throw new PosRefused('This shift is already closed.');
    if (shift.user_id !== userId) throw new PosRefused('Only the cashier who opened this shift can close it.');
    const sum = await shiftSummary(shiftId, db);
    await db.query('UPDATE shifts SET closed_at = now(), expected_cash = $1, counted_cash = $2, note = $3 WHERE id = $4', [sum.expected, counted, note, shiftId]);
    return { expected: sum.expected, counted, difference: counted - sum.expected };
  });
}

/* ---------- Products and stock ---------- */

// The price a variant sells at: its own, or the product's.
export const variantPrice = (v) => (v.price === null || v.price === undefined ? Number(v.product_price) : Number(v.price));

const VARIANT_SELECT = `SELECT v.id, v.product_id, v.size, v.colour, v.sku, v.barcode, v.price, v.stock, v.active,
  p.name, p.brand, p.category, p.price AS product_price, p.active AS product_active, p.kind
  FROM product_variants v JOIN products p ON p.id = v.product_id`;

const tillVariant = (v) => ({
  id: v.id,
  productId: v.product_id,
  name: v.name,
  brand: v.brand,
  size: v.size,
  colour: v.colour,
  sku: v.sku,
  barcode: v.barcode,
  label: variantLabel(v),
  price: variantPrice(v),
  stock: v.stock,
  kind: v.kind || 'BRANDED',
});

// What the cashier typed or scanned: an exact barcode or SKU comes back as `exact`, so a scan adds the item at
// once; otherwise up to 24 products that match by name, brand or code.
export async function findForTill(text) {
  const t = String(text || '').trim().slice(0, 80);
  if (!t) return { exact: null, matches: [] };
  const { rows: exact } = await q(
    `${VARIANT_SELECT} WHERE (v.barcode = $1 OR lower(v.sku) = lower($1)) AND v.active AND p.active LIMIT 1`,
    [t]
  );
  if (exact[0]) return { exact: tillVariant(exact[0]), matches: [] };
  // An unbranded item's barcodes, including old-system stickers linked to it.
  const { rows: linked } = await q(`${VARIANT_SELECT} JOIN variant_barcodes b ON b.variant_id = v.id WHERE b.code = $1 AND v.active AND p.active LIMIT 1`, [t]);
  if (linked[0]) return { exact: tillVariant(linked[0]), matches: [] };
  // The same code written without its dash or spaces (a tag printing BS001302 for BS0013-02).
  const bare = t.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (bare.length >= 6) {
    const { rows: loose } = await q(
      `${VARIANT_SELECT} WHERE regexp_replace(lower(v.sku), '[^a-z0-9]', '', 'g') = $1 AND v.active AND p.active LIMIT 2`,
      [bare]
    );
    if (loose.length === 1) return { exact: tillVariant(loose[0]), matches: [] };
    // A Titan model with its two-letter prefix (NU90077KM01, NR2370YM01): the code is the rest.
    const prefixed = /^[a-z]{2}(\d[a-z0-9]{4,})$/.exec(bare);
    if (prefixed) {
      const { rows: tail } = await q(
        `${VARIANT_SELECT} WHERE regexp_replace(lower(v.sku), '[^a-z0-9]', '', 'g') = $1 AND v.active AND p.active LIMIT 2`,
        [prefixed[1]]
      );
      if (tail.length === 1) return { exact: tillVariant(tail[0]), matches: [] };
    }
  }
  // A shop barcode from one of our own price tags.
  const tagId = variantIdFromShopCode(t);
  if (tagId) {
    const { rows: tagged } = await q(`${VARIANT_SELECT} WHERE v.id = $1 AND v.active AND p.active`, [tagId]);
    if (tagged[0]) return { exact: tillVariant(tagged[0]), matches: [] };
  }
  const matches = await searchVariants(t);
  const codeLike = !/\s/.test(t) && t.length >= 6 && /\d/.test(t) && /[a-z]/i.test(t);
  if (codeLike && matches.length === 1) return { exact: matches[0], matches: [] };
  return { exact: null, matches };
}

// Items for a search or a half-typed word. Every word must match the start of a word in the brand, name, code,
// barcode, size, colour or category ("ua" finds UA, not QUARTZ; "run" finds RUN, not TRUNK); a word with
// digits may sit anywhere in a code ("1643" finds HL1643-07). A plural also finds the singular ("shorts"), and
// a few words find the abbreviations the supplier invoices use. A code that is nearly right (a wrong or
// missing size, as LM034906 for LM0349-08) brings up that style's sizes. Closest codes first, then the brand
// typed, then by name. Up to `limit` variants.
const SEARCH_ALSO = { heusen: ['heu'], bottle: ['wb'], bottles: ['wb'], running: ['run'], tshirt: ['tee'], tshirts: ['tee'] };

export async function searchVariants(text, limit = 24) {
  const t = String(text || '').trim().slice(0, 80);
  if (t.length < 2) return [];
  const words = t.toLowerCase().split(/\s+/).map((w) => w.replace(/[^a-z0-9]/g, '')).filter(Boolean).slice(0, 5);
  if (!words.length) return [];
  const hay = "lower(coalesce(p.brand,'') || ' ' || p.name || ' ' || v.sku || ' ' || coalesce(v.barcode,'') || ' ' || coalesce(v.size,'') || ' ' || coalesce(v.colour,'') || ' ' || coalesce(p.category,''))";
  const hayBare = `regexp_replace(${hay}, '[^a-z0-9]', '', 'g')`;
  const params = [];
  const wordConds = words.map((w) => {
    const forms = new Set([w, ...(SEARCH_ALSO[w] || [])]);
    if (w.length > 3 && w.endsWith('s')) forms.add(w.slice(0, -1));
    const ors = [...forms].map((f) => { params.push(`(^|[^a-z0-9])${f}`); return `${hay} ~ $${params.length}`; });
    if (/\d/.test(w) && w.length >= 3) { params.push(`%${w}%`); ors.push(`${hayBare} LIKE $${params.length}`); }
    return `(${ors.join(' OR ')})`;
  });
  const bare = words.join('');
  const skuBare = "regexp_replace(lower(v.sku), '[^a-z0-9]', '', 'g')";
  params.push(`${bare}%`);
  const starts = `$${params.length}`;
  let near = 'FALSE';
  let codeRank = `CASE WHEN ${skuBare} LIKE ${starts} THEN 0 ELSE 2 END`;
  if (bare.length >= 5 && /\d/.test(bare)) {
    params.push(`${bare.slice(0, 6)}%`);
    const style = `$${params.length}`;
    near = `(${skuBare} LIKE ${starts} OR ${skuBare} LIKE ${style})`;
    codeRank = `CASE WHEN ${skuBare} LIKE ${starts} THEN 0 WHEN ${skuBare} LIKE ${style} THEN 1 ELSE 2 END`;
  }
  params.push(`${words[0]}%`);
  const brandRank = `CASE WHEN lower(coalesce(p.brand,'')) LIKE $${params.length} THEN 0 ELSE 1 END`;
  params.push(limit);
  const { rows } = await q(
    `${VARIANT_SELECT} WHERE v.active AND p.active AND ((${wordConds.join(' AND ')}) OR ${near})
     ORDER BY ${codeRank}, ${brandRank}, (v.stock > 0) DESC, p.name, v.id LIMIT $${params.length}`,
    params
  );
  return rows.map(tillVariant);
}

// Adds (or with a negative qty takes away) stock and keeps a record of why.
export async function moveStock(db, { variantId, qty, kind, saleId = null, grnId = null, note = '', userId = null }) {
  if (!qty) return;
  await db.query('UPDATE product_variants SET stock = stock + $1 WHERE id = $2', [qty, variantId]);
  await db.query('INSERT INTO stock_moves (variant_id, qty, kind, sale_id, grn_id, note, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7)', [variantId, qty, kind, saleId, grnId, note, userId]);
}

// A unique SKU for a new variant: P0012-M-BLA, with a number added if that is taken.
export async function makeSku(db, productId, size, colour) {
  const part = (s, n) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, n);
  const base = [`P${String(productId).padStart(4, '0')}`, part(size, 4), part(colour, 3)].filter(Boolean).join('-');
  for (let i = 0; i < 100; i++) {
    const sku = i ? `${base}-${i + 1}` : base;
    const { rows } = await db.query('SELECT 1 FROM product_variants WHERE lower(sku) = lower($1)', [sku]);
    if (!rows[0]) return sku;
  }
  return `${base}-${Date.now()}`;
}

/* ---------- Bills ---------- */

const money = (v) => Math.max(Math.round(Number(v) || 0), 0);
// The most a price typed at the till can be (Rs 999,999); the dearest item in the shop is far below it.
const MAX_TYPED_PRICE = 999999;
const MAX_CARD_LINES = 4;

// The card and provider lines of a payment: [{ terminalId, amount, cardType, last4, approval }]. The till sends
// pay.cards; an older till sends one pay.card amount with pay.cardRef.
export function readCardLines(pay = {}) {
  if (!Array.isArray(pay.cards)) {
    const amount = money(pay.card);
    return amount > 0 ? [{ terminalId: null, amount, cardType: '', last4: '', approval: '', ref: String(pay.cardRef || '').trim().slice(0, 60) }] : [];
  }
  return pay.cards.slice(0, MAX_CARD_LINES).map((c) => ({
    terminalId: Number.isInteger(Number(c?.terminalId)) && Number(c.terminalId) > 0 ? Number(c.terminalId) : null,
    amount: money(String(c?.amount ?? '').replace(/[^\d.]/g, '')),
    cardType: CARD_TYPES[c?.cardType] ? c.cardType : '',
    last4: String(c?.last4 || '').replace(/\D/g, '').slice(-4),
    approval: String(c?.approval || '').replace(/[^0-9A-Za-z]/g, '').slice(0, 12).toUpperCase(),
    ref: '',
  })).filter((c) => c.amount > 0);
}

// Checks the machines named on card lines are set up and in use. Returns a Map of id → terminal.
async function checkTerminals(db, cardLines) {
  const ids = [...new Set(cardLines.map((c) => c.terminalId).filter(Boolean))];
  if (ids.length === 0) return new Map();
  const { rows } = await db.query('SELECT id, name, kind FROM pay_terminals WHERE id = ANY($1::int[]) AND active', [ids]);
  const map = new Map(rows.map((t) => [t.id, t]));
  for (const id of ids) if (!map.has(id)) throw new PosRefused('A card machine on this payment is no longer in use. Choose another.');
  return map;
}

async function insertCardPayment(db, saleId, c, terminals) {
  const t = c.terminalId ? terminals.get(c.terminalId) : null;
  const reference = c.ref || cardLabel({ card_type: c.cardType, card_last4: c.last4, approval_code: c.approval }, t?.name);
  await db.query(
    `INSERT INTO sale_payments (sale_id, method, amount, reference, terminal_id, card_type, card_last4, approval_code)
     VALUES ($1,'CARD',$2,$3,$4,$5,$6,$7)`,
    [saleId, c.amount, reference.slice(0, 120), t?.id || null, c.cardType, c.last4, c.approval]
  );
}

// Completes a bill. `cart` is what the till sends:
//   { lines: [{ variantId, qty, discount: { type, value } }], billDiscount, memberId, pointsCodeId,
//     pay: { card, cardRef, bank, bankRef, cashTendered }, note }
// Returns { saleId, receiptNo, total, change, pointsUsed, pointsEarned, balance, memberId, purchaseId }.
// Throws PosRefused with a message for the cashier.
export async function completeSale({ user, cart, settings, foundingTierId }) {
  const ps = posSettings(settings);
  const input = Array.isArray(cart?.lines) ? cart.lines.slice(0, MAX_LINES) : [];
  // A line is a catalogue variant ({ variantId }) or an open SKU ({ sku, price, name }): any code the cashier
  // scanned or typed, at the price they entered, whether or not the catalogue knows it.
  const lines = [];
  for (const l of input) {
    const qty = Math.min(Math.floor(Number(l.qty) || 0), MAX_QTY);
    const discount = l.discount && { type: l.discount.type === 'pct' ? 'pct' : 'rs', value: Number(l.discount.value) || 0 };
    if (qty <= 0) continue;
    // A quick sale: an untagged unbranded item sold by category and price, with a manager's approval.
    if (l.quick) {
      lines.push({ quick: true, open: true, categoryId: Number(l.categoryId), unitPrice: Math.round(Number(l.price)), qty, discount, token: String(l.token || '') });
      continue;
    }
    if (l.variantId) {
      const variantId = Number(l.variantId);
      // The cashier's price is used only for a catalogue item with no selling price yet (checked below).
      const typed = l.price === undefined || l.price === null || l.price === '' ? null : Math.round(Number(l.price));
      if (Number.isInteger(variantId)) lines.push({ variantId, qty, discount, typed: Number.isFinite(typed) ? typed : null });
      continue;
    }
    const sku = cleanSku(l.sku);
    if (!sku) throw new PosRefused('An item on the bill has no SKU. Remove it and scan it again.');
    const price = Math.round(Number(l.price));
    if (!Number.isFinite(price) || price < 0) throw new PosRefused(`Enter the price for ${sku}.`);
    // A price this long is a barcode scanned into the price box, never a real price.
    if (price > MAX_TYPED_PRICE) throw new PosRefused(`Rs ${price.toLocaleString('en-LK')} for ${sku} looks like a barcode, not a price. Take it off the bill and enter the price from the tag.`);
    const name = String(l.name || '').trim().replace(/\s+/g, ' ').slice(0, 120);
    lines.push({ open: true, sku, unitPrice: price, name: name ? `${name} · ${sku}` : sku, qty, discount });
  }
  if (lines.length === 0) throw new PosRefused('The bill is empty. Scan an item first.');
  const memberId = cart.memberId ? Number(cart.memberId) : null;
  const codeId = cart.pointsCodeId ? Number(cart.pointsCodeId) : null;
  if (codeId && !memberId) throw new PosRefused('Points can only be used with the member on the bill.');
  const pay = cart.pay || {};
  const note = String(cart.note || '').trim().replace(/\s+/g, ' ').slice(0, 140);

  return tx(async (db) => {
    const { rows: shifts } = await db.query('SELECT id FROM shifts WHERE user_id = $1 AND closed_at IS NULL', [user.id]);
    if (!shifts[0]) throw new PosRefused('Open your shift on the till first.');
    const shiftId = shifts[0].id;

    for (const l of lines) {
      if (!l.quick) continue;
      if (!ps.quickSale) throw new PosRefused('Quick sales are switched off. Ask the owner.');
      const ok = await readApproval(l.token, 'quick_sale');
      if (!ok || Number(ok.categoryId) !== l.categoryId || Number(ok.price) !== l.unitPrice || l.qty > Number(ok.qty)) {
        throw new PosRefused('A quick sale needs a manager to approve it again. Remove it and add it once more.');
      }
      const { rows: cat } = await db.query('SELECT name, code FROM unbranded_categories WHERE id = $1', [l.categoryId]);
      if (!cat[0]) throw new PosRefused('That category no longer exists.');
      if (!l.unitPrice || l.unitPrice > MAX_TYPED_PRICE) throw new PosRefused('Check the quick sale price.');
      l.name = `Quick sale · ${cat[0].name}`;
      l.sku = `QS-${cat[0].code}`;
      l.approvedBy = Number(ok.approverId) || null;
    }

    // Lock the variants, so two tills selling the last one count stock correctly. Open SKUs have no stock.
    const ids = [...new Set(lines.filter((l) => !l.open).map((l) => l.variantId))];
    const { rows: variants } = await db.query(`${VARIANT_SELECT} WHERE v.id = ANY($1::int[]) FOR UPDATE OF v`, [ids]);
    const byId = new Map(variants.map((v) => [v.id, v]));
    for (const l of lines) {
      if (l.open) continue;
      const v = byId.get(l.variantId);
      if (!v) throw new PosRefused('An item on the bill no longer exists. Remove it and scan it again.');
      if (!v.active || !v.product_active) throw new PosRefused(`${variantLabel(v)} is no longer on sale.`);
      // Imported without a selling price (for example from a supplier invoice): the price comes from the tag.
      if (variantPrice(v) === 0) {
        if (!l.typed || l.typed <= 0 || l.typed > MAX_TYPED_PRICE) throw new PosRefused(`${variantLabel(v)} has no selling price yet. Enter the price from the tag.`);
        l.unitPrice = l.typed;
      }
    }
    if (!ps.allowNegativeStock) {
      for (const id of ids) {
        const v = byId.get(id);
        const want = lines.filter((l) => !l.open && l.variantId === id).reduce((a, l) => a + l.qty, 0);
        if (want > v.stock) throw new PosRefused(`Only ${v.stock} of ${variantLabel(v)} in stock.`);
      }
    }

    const bill = priceBill(
      lines.map((l) => (l.open || l.unitPrice ? l : { ...l, unitPrice: variantPrice(byId.get(l.variantId)) })),
      cart.billDiscount && { type: cart.billDiscount.type === 'pct' ? 'pct' : 'rs', value: Number(cart.billDiscount.value) || 0 },
      ps.vatPct
    );
    if (user.role !== 'OWNER' && bill.discountPct > ps.staffMaxDiscountPct + 1e-9) {
      throw new PosRefused(`Discounts on this bill come to ${bill.discountPct.toFixed(1)}%. Staff can give up to ${ps.staffMaxDiscountPct}%; ask the owner.`);
    }

    // Points: the code must belong to the member on the bill and be worth no more than the bill.
    let codePoints = 0;
    if (codeId) {
      const { rows } = await db.query('SELECT points FROM points_codes WHERE id = $1 AND member_id = $2', [codeId, memberId]);
      if (!rows[0]) throw new PosRefused('That points code is not for this member.');
      codePoints = rows[0].points;
      if (codePoints > bill.total) throw new PosRefused(`The points (${pts(codePoints)}) are worth more than the bill (${rs(bill.total)}). Send a code for fewer points.`);
    }
    if (memberId) {
      const { rows } = await db.query('SELECT id FROM members WHERE id = $1', [memberId]);
      if (!rows[0]) throw new PosRefused('That member no longer exists. Take them off the bill.');
    }

    const cardLines = readCardLines(pay);
    const terminals = await checkTerminals(db, cardLines);
    const card = cardLines.reduce((a, c) => a + c.amount, 0);
    const bank = money(pay.bank);
    const tendered = money(pay.cashTendered);
    const st = settle(bill.total, { points: codePoints, card, bank, cashTendered: tendered });
    if (st.over > 0) throw new PosRefused(`Card and bank transfer come to ${rs(st.over)} more than is left to pay.`);
    if (st.short > 0) throw new PosRefused(`${rs(st.short)} still to pay.`);

    const { rows: saleRows } = await db.query(
      `INSERT INTO sales (kind, member_id, shift_id, subtotal, discount, total, vat, points_used, cash_tendered, change_given, note, created_by)
       VALUES ('SALE',$1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,
      [memberId, shiftId, bill.subtotal, bill.discount, bill.total, bill.vat, codePoints, st.cash > 0 ? tendered : 0, st.cash > 0 ? st.change : 0, note, user.id]
    );
    const saleId = saleRows[0].id;
    const no = receiptNo({ id: saleId, kind: 'SALE' });

    for (const l of bill.lines) {
      if (l.open) {
        await db.query(
          `INSERT INTO sale_items (sale_id, variant_id, name, sku, qty, unit_price, discount, total, open_sku, restocked, item_kind, quick_sale, approved_by)
           VALUES ($1,NULL,$2,$3,$4,$5,$6,$7,TRUE,FALSE,$8,$9,$10)`,
          [saleId, l.name, l.sku, l.qty, l.unitPrice, l.discount, l.total, l.quick ? 'UNBRANDED' : 'BRANDED', Boolean(l.quick), l.approvedBy || null]
        );
        continue;
      }
      const v = byId.get(l.variantId);
      await db.query(
        'INSERT INTO sale_items (sale_id, variant_id, name, sku, qty, unit_price, discount, total, item_kind) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)',
        [saleId, v.id, variantLabel(v), v.sku, l.qty, l.unitPrice, l.discount, l.total, v.kind === 'UNBRANDED' ? 'UNBRANDED' : 'BRANDED']
      );
      await moveStock(db, { variantId: v.id, qty: -l.qty, kind: 'SALE', saleId, note: no, userId: user.id });
    }

    for (const c of cardLines) await insertCardPayment(db, saleId, c, terminals);
    const payments = [
      ['POINTS', codePoints, ''],
      ['BANK', bank, String(pay.bankRef || '').trim().slice(0, 60)],
      ['CASH', st.cash, ''],
    ];
    for (const [method, amount, ref] of payments) {
      if (amount > 0) await db.query('INSERT INTO sale_payments (sale_id, method, amount, reference) VALUES ($1,$2,$3,$4)', [saleId, method, amount, ref]);
    }

    try {
      if (codeId) await spendVerifiedCode(db, { codeId, memberId, saleId, userId: user.id, note: `Paid ${no}` });
    } catch (e) {
      if (e instanceof PointsRefused) throw new PosRefused(e.message);
      throw e;
    }

    // The member's loyalty purchase: what they paid apart from points.
    let purchaseId = null;
    let pointsEarned = 0;
    let balance = null;
    if (memberId) {
      const paid = bill.total - codePoints;
      if (paid > 0) {
        purchaseId = await recordPurchase(db, { memberId, amount: paid, note: no, userId: user.id, foundingTierId });
        await db.query('UPDATE sales SET purchase_id = $1 WHERE id = $2', [purchaseId, saleId]);
        const { rows } = await db.query('SELECT points FROM points_ledger WHERE purchase_id = $1', [purchaseId]);
        pointsEarned = rows[0]?.points || 0;
      }
      const { rows } = await db.query('SELECT points_balance FROM members WHERE id = $1', [memberId]);
      balance = rows[0]?.points_balance ?? null;
    }

    return { saleId, receiptNo: no, total: bill.total, change: st.change, cash: st.cash, pointsUsed: codePoints, pointsEarned, balance, memberId, purchaseId };
  });
}

// A bill with what has already been returned from each line, for the returns screen.
export async function saleForReturn(saleId) {
  const { rows } = await q(
    `SELECT s.*, m.full_name, m.phone FROM sales s LEFT JOIN members m ON m.id = s.member_id WHERE s.id = $1`,
    [saleId]
  );
  const sale = rows[0];
  if (!sale) return null;
  const { rows: items } = await q(
    `SELECT i.*,
       COALESCE((SELECT sum(r.qty) FROM sale_items r JOIN sales rs ON rs.id = r.sale_id WHERE r.original_item_id = i.id AND rs.status = 'DONE'), 0)::int AS returned,
       COALESCE((SELECT sum(r.total) FROM sale_items r JOIN sales rs ON rs.id = r.sale_id WHERE r.original_item_id = i.id AND rs.status = 'DONE'), 0)::bigint AS refunded
     FROM sale_items i WHERE i.sale_id = $1 ORDER BY i.id`,
    [saleId]
  );
  return { sale, items };
}

// Returns items from a bill. `items`: [{ itemId, qty, restock }]. method: how money goes back (CASH, CARD, BANK).
// Returns { saleId, receiptNo, refund, pointsBack }.
export async function returnSale({ user, saleId, items, method, reference = '', terminalId = null, note = '', foundingTierId }) {
  if (!['CASH', 'CARD', 'BANK'].includes(method)) throw new PosRefused('Choose how the money goes back.');
  const wanted = (Array.isArray(items) ? items : [])
    .map((i) => ({ itemId: Number(i.itemId), qty: Math.floor(Number(i.qty) || 0), restock: i.restock !== false }))
    .filter((i) => Number.isInteger(i.itemId) && i.qty > 0);
  if (wanted.length === 0) throw new PosRefused('Choose what is coming back.');

  return tx(async (db) => {
    const { rows: shifts } = await db.query('SELECT id FROM shifts WHERE user_id = $1 AND closed_at IS NULL', [user.id]);
    if (!shifts[0]) throw new PosRefused('Open your shift on the till first.');
    const { rows: saleRows } = await db.query('SELECT * FROM sales WHERE id = $1 FOR UPDATE', [saleId]);
    const orig = saleRows[0];
    if (!orig || orig.kind !== 'SALE') throw new PosRefused('That bill could not be found.');
    if (orig.status !== 'DONE') throw new PosRefused('That bill was voided, so nothing can be returned from it.');

    const { rows: origItems } = await db.query(
      `SELECT i.*,
         COALESCE((SELECT sum(r.qty) FROM sale_items r JOIN sales rs ON rs.id = r.sale_id WHERE r.original_item_id = i.id AND rs.status = 'DONE'), 0)::int AS returned,
         COALESCE((SELECT sum(r.total) FROM sale_items r JOIN sales rs ON rs.id = r.sale_id WHERE r.original_item_id = i.id AND rs.status = 'DONE'), 0)::bigint AS refunded
       FROM sale_items i WHERE i.sale_id = $1`,
      [saleId]
    );
    const byId = new Map(origItems.map((i) => [i.id, i]));
    const lines = [];
    for (const w of wanted) {
      const i = byId.get(w.itemId);
      if (!i) throw new PosRefused('An item is not on that bill.');
      const left = i.qty - i.returned;
      if (w.qty > left) throw new PosRefused(left > 0 ? `Only ${left} of ${i.name} can still come back.` : `${i.name} has already come back.`);
      // The last ones back take whatever is left of the line, so rounding never refunds more than it cost.
      const total = w.qty === left ? Number(i.total) - Number(i.refunded) : Math.round((Number(i.total) * w.qty) / i.qty);
      lines.push({ item: i, qty: w.qty, restock: w.restock, gross: w.qty * Number(i.unit_price), total });
    }
    const refund = lines.reduce((a, l) => a + l.total, 0);
    const subtotal = lines.reduce((a, l) => a + l.gross, 0);

    // Points that paid for the bill come back as points, in proportion; the rest goes back as money.
    const { rows: prior } = await db.query(
      `SELECT COALESCE(sum(points_used), 0)::int AS back, COALESCE(sum(total), 0)::bigint AS refunded FROM sales
       WHERE original_sale_id = $1 AND kind = 'RETURN' AND status = 'DONE'`,
      [saleId]
    );
    const pointsLeft = Math.max(orig.points_used - prior[0].back, 0);
    const everything = Number(prior[0].refunded) + refund >= Number(orig.total);
    const pointsBack = orig.total > 0 ? Math.min(everything ? pointsLeft : Math.round((refund * orig.points_used) / Number(orig.total)), pointsLeft, refund) : 0;
    const moneyBack = refund - pointsBack;
    const vatPct = orig.total > 0 && orig.vat > 0 ? (Number(orig.vat) * 100) / (Number(orig.total) - Number(orig.vat)) : 0;
    const vat = vatPct > 0 ? Math.round((refund * vatPct) / (100 + vatPct)) : 0;

    const { rows: added } = await db.query(
      `INSERT INTO sales (kind, original_sale_id, member_id, shift_id, subtotal, discount, total, vat, points_used, note, created_by)
       VALUES ('RETURN',$1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
      [saleId, orig.member_id, shifts[0].id, subtotal, subtotal - refund, refund, vat, pointsBack, String(note || '').trim().slice(0, 140), user.id]
    );
    const returnId = added[0].id;
    const no = receiptNo({ id: returnId, kind: 'RETURN' });
    for (const l of lines) {
      await db.query(
        `INSERT INTO sale_items (sale_id, variant_id, name, sku, qty, unit_price, discount, total, original_item_id, restocked, open_sku, item_kind, quick_sale)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
        [returnId, l.item.variant_id, l.item.name, l.item.sku, l.qty, l.item.unit_price, l.gross - l.total, l.total, l.item.id, l.restock && Boolean(l.item.variant_id), l.item.open_sku, l.item.item_kind || 'BRANDED', Boolean(l.item.quick_sale)]
      );
      if (l.restock && l.item.variant_id) await moveStock(db, { variantId: l.item.variant_id, qty: l.qty, kind: 'RETURN', saleId: returnId, note: no, userId: user.id });
    }
    if (moneyBack > 0 && method === 'CARD') {
      // Refunded on a card machine: the machine's takings go down by it.
      const line = { terminalId: Number(terminalId) > 0 ? Number(terminalId) : null, amount: moneyBack, cardType: '', last4: '', approval: '', ref: String(reference || '').trim().slice(0, 60) };
      const terminals = await checkTerminals(db, [line]);
      if (!line.ref && line.terminalId) line.ref = terminals.get(line.terminalId).name;
      await insertCardPayment(db, returnId, line, terminals);
    } else if (moneyBack > 0) await db.query('INSERT INTO sale_payments (sale_id, method, amount, reference) VALUES ($1,$2,$3,$4)', [returnId, method, moneyBack, String(reference || '').trim().slice(0, 60)]);
    if (pointsBack > 0) await db.query("INSERT INTO sale_payments (sale_id, method, amount) VALUES ($1,'POINTS',$2)", [returnId, pointsBack]);

    let purchaseId = null;
    if (orig.member_id) {
      const { rows: mem } = await db.query('SELECT total_spend FROM members WHERE id = $1 FOR UPDATE', [orig.member_id]);
      if (mem[0]) {
        if (pointsBack > 0) {
          await db.query("INSERT INTO points_ledger (member_id, kind, points, note, created_by, sale_id) VALUES ($1,'ADJUST',$2,$3,$4,$5)",
            [orig.member_id, pointsBack, `Points back with ${no}`, user.id, returnId]);
          await refreshPoints(db, orig.member_id);
        }
        // The loyalty refund, never more than the member's recorded spend.
        const loyalty = Math.min(moneyBack, Number(mem[0].total_spend));
        if (loyalty > 0) {
          try {
            purchaseId = await recordPurchase(db, { memberId: orig.member_id, amount: loyalty, refund: true, note: no, userId: user.id, foundingTierId });
          } catch (e) {
            if (e instanceof PurchaseRefused) throw new PosRefused(e.message);
            throw e;
          }
          await db.query('UPDATE sales SET purchase_id = $1 WHERE id = $2', [purchaseId, returnId]);
        }
      }
    }
    return { saleId: returnId, receiptNo: no, refund, moneyBack, pointsBack, memberId: orig.member_id, purchaseId };
  });
}

// Owner only: undoes a bill or a return completely. Stock goes back, the loyalty entry is removed and points
// spent or given back are reversed. A bill with returns against it needs those voided first.
export async function voidSale({ user, saleId, reason, foundingTierId }) {
  return tx(async (db) => {
    const { rows } = await db.query('SELECT * FROM sales WHERE id = $1 FOR UPDATE', [saleId]);
    const sale = rows[0];
    if (!sale) throw new PosRefused('That bill could not be found.');
    if (sale.status === 'VOID') throw new PosRefused('That bill is already voided.');
    if (sale.kind === 'SALE') {
      const { rows: rets } = await db.query("SELECT id FROM sales WHERE original_sale_id = $1 AND status = 'DONE'", [saleId]);
      if (rets.length) throw new PosRefused(`Items from this bill came back on ${rets.map((r) => receiptNo({ id: r.id, kind: 'RETURN' })).join(', ')}. Void ${rets.length === 1 ? 'that return' : 'those returns'} first.`);
    }
    const no = receiptNo(sale);
    const { rows: moves } = await db.query("SELECT variant_id, qty FROM stock_moves WHERE sale_id = $1 AND kind IN ('SALE','RETURN')", [saleId]);
    for (const m of moves) await moveStock(db, { variantId: m.variant_id, qty: -m.qty, kind: 'VOID', saleId, note: `Void ${no}`, userId: user.id });

    if (sale.member_id) {
      const { rows: ledger } = await db.query("SELECT points FROM points_ledger WHERE sale_id = $1 AND kind IN ('REDEEM','ADJUST')", [saleId]);
      for (const l of ledger) {
        await db.query("INSERT INTO points_ledger (member_id, kind, points, note, created_by, sale_id) VALUES ($1,'ADJUST',$2,$3,$4,$5)",
          [sale.member_id, -l.points, `Void ${no}`, user.id, saleId]);
      }
      // Removing the loyalty entry takes its points with it (points_ledger cascades).
      if (sale.purchase_id) await db.query('DELETE FROM purchases WHERE id = $1', [sale.purchase_id]);
      await refreshPoints(db, sale.member_id);
      await refreshSpend(db, sale.member_id);
      await recomputeMember(db, sale.member_id, foundingTierId);
    }
    await db.query("UPDATE sales SET status = 'VOID', voided_by = $1, voided_at = now(), void_reason = $2 WHERE id = $3", [user.id, reason, saleId]);
    return { receiptNo: no, memberNo: sale.member_id ? memberNo(sale.member_id) : null };
  });
}

// One bill with its lines, payments and member, for the receipt and the sale page.
export async function loadSale(saleId) {
  const [{ rows }, { rows: items }, { rows: payments }] = await Promise.all([
    q(`SELECT s.*, m.full_name, m.phone, m.points_balance, t.name AS tier, u.name AS cashier, vu.name AS voided_by_name
       FROM sales s LEFT JOIN members m ON m.id = s.member_id LEFT JOIN tiers t ON t.id = m.tier_id
       LEFT JOIN users u ON u.id = s.created_by LEFT JOIN users vu ON vu.id = s.voided_by WHERE s.id = $1`, [saleId]),
    q('SELECT * FROM sale_items WHERE sale_id = $1 ORDER BY id', [saleId]),
    q("SELECT p.*, t.name AS terminal_name FROM sale_payments p LEFT JOIN pay_terminals t ON t.id = p.terminal_id WHERE p.sale_id = $1 ORDER BY CASE p.method WHEN 'POINTS' THEN 0 WHEN 'CARD' THEN 1 WHEN 'BANK' THEN 2 ELSE 3 END, p.id", [saleId]),
  ]);
  const sale = rows[0];
  if (!sale) return null;
  let earned = 0;
  if (sale.purchase_id) {
    const { rows: l } = await q('SELECT points FROM points_ledger WHERE purchase_id = $1', [sale.purchase_id]);
    earned = l[0]?.points || 0;
  }
  return { sale, items, payments, earned };
}

/* ---------- Card machines and the cash drawer ---------- */

// The card machines and providers the till offers, in the owner's order.
export async function activeTerminals() {
  const { rows } = await q('SELECT id, name, kind FROM pay_terminals WHERE active ORDER BY sort_order, name');
  return rows;
}

// Records the drawer being opened without a sale. Refused without an open shift.
export async function logDrawerOpen({ userId, reason }) {
  const shift = await openShiftFor(userId);
  if (!shift) throw new PosRefused('Open your shift first.');
  await q('INSERT INTO drawer_opens (shift_id, reason, created_by) VALUES ($1,$2,$3)', [shift.id, String(reason || '').trim().slice(0, 120), userId]);
  return shift.id;
}

// Links a barcode scanned off a tag to the catalogue item it belongs to, so that tag scans from then on.
// Returns the item as the till needs it. Throws PosRefused with a message for the cashier.
export async function linkBarcode({ variantId, code, userId }) {
  const c = String(code || '').trim();
  if (!/^[\x21-\x7E]{3,60}$/.test(c)) throw new PosRefused('That does not look like a barcode. Scan the tag again.');
  const { rows } = await q(`${VARIANT_SELECT} WHERE v.id = $1`, [Number(variantId)]);
  const v = rows[0];
  if (!v) throw new PosRefused('That item no longer exists.');
  if (v.barcode && v.barcode !== c) throw new PosRefused(`${variantLabel(v)} already has barcode ${v.barcode}. The owner can change it on the product page.`);
  try {
    await q('UPDATE product_variants SET barcode = $1 WHERE id = $2', [c, v.id]);
  } catch (e) {
    if (e.code === '23505') {
      const { rows: other } = await q(`${VARIANT_SELECT} WHERE v.barcode = $1`, [c]);
      throw new PosRefused(`Barcode ${c} is already on ${other[0] ? variantLabel(other[0]) : 'another item'}.`);
    }
    throw e;
  }
  return tillVariant({ ...v, barcode: c });
}
