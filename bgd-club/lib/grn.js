import { variantIdFromShopCode } from './pos-calc';
import { q, tx } from './db';
import { makeSku, moveStock } from './pos';
import { parseCsv } from './products';

// Goods received notes (see README, "Goods received notes"):
// - A GRN is one supplier invoice. Each line has what was invoiced and what actually arrived.
// - Posting adds only what arrived to stock, each move linked to the GRN. A line matches a product by its SKU,
//   then its barcode; a line that matches nothing creates the product, with the GRN's selling price.
//   Products that already exist keep their selling price: a GRN never changes a price on the shelf.
// - Invoiced but not received is a shortage, valued at the line's unit cost, claimed from the supplier.
// - A posted GRN cannot be edited. The owner can void it, which takes its stock back out.

export class GrnRefused extends Error {}

export const grnNo = (id) => `GRN-${String(id).padStart(6, '0')}`;

const clean = (v, max = 120) => String(v ?? '').trim().replace(/\s+/g, ' ').slice(0, max);
const int = (v) => {
  const s = String(v ?? '').replace(/,/g, '').trim();
  return s === '' ? null : Math.round(Number(s));
};
const money2 = (v) => {
  const s = String(v ?? '').replace(/[^\d.]/g, '');
  return s === '' ? null : Math.round(Number(s) * 100) / 100;
};

// Money as whole rupees: unit costs keep cents, so line values are rounded to the cent first.
export const cents = (n) => Math.round(Number(n) * 100) / 100;

const COLS = {
  name: ['name', 'product', 'description', 'item', 'item name'],
  brand: ['brand'],
  category: ['category'],
  size: ['size'],
  colour: ['colour', 'color'],
  sku: ['sku', 'code', 'item code', 'item no'],
  barcode: ['barcode', 'ean', 'upc'],
  invoiced: ['invoiced', 'invoiced qty', 'invoice qty', 'qty', 'quantity'],
  received: ['received', 'received qty'],
  stock: ['stock'],
  cost: ['cost', 'unit cost', 'unit price', 'net price'],
  price: ['price', 'selling price', 'mrp', 'retail price'],
};

// CSV rows into GRN lines. Columns: name, sku and invoiced (or qty) are needed; received defaults to invoiced.
// Returns { lines, problems }.
export function readGrnCsv(text) {
  const rows = parseCsv(text);
  if (rows.length < 2) return { lines: [], problems: ['The file needs a header row and at least one line.'] };
  const header = rows[0].map((h) => clean(h, 40).toLowerCase());
  const col = {};
  for (const [k, names] of Object.entries(COLS)) {
    const i = header.findIndex((h) => names.includes(h));
    if (i >= 0) col[k] = i;
  }
  const missing = ['name', 'sku'].filter((k) => col[k] === undefined);
  if (col.invoiced === undefined && col.stock === undefined) missing.push('invoiced');
  if (missing.length) return { lines: [], problems: [`Missing column${missing.length > 1 ? 's' : ''}: ${missing.join(', ')}.`] };
  const lines = [];
  const problems = [];
  rows.slice(1).forEach((r, n) => {
    const get = (k) => (col[k] === undefined ? '' : r[col[k]] ?? '');
    const at = `Line ${n + 2}`;
    const invoiced = int(col.invoiced !== undefined ? get('invoiced') : get('stock'));
    const received = col.received !== undefined && String(get('received')).trim() !== '' ? int(get('received')) : invoiced;
    const line = {
      name: clean(get('name'), 160),
      brand: clean(get('brand'), 60),
      category: clean(get('category'), 60),
      size: clean(get('size'), 30),
      colour: clean(get('colour'), 30),
      sku: clean(get('sku'), 60).replace(/\s/g, ''),
      barcode: clean(get('barcode'), 60).replace(/\s/g, ''),
      invoiced,
      received,
      cost: money2(get('cost')) ?? 0,
      price: int(get('price')),
    };
    if (!line.name || !line.sku) problems.push(`${at}: needs a name and a SKU.`);
    else if (!Number.isInteger(invoiced) || invoiced < 0 || !Number.isInteger(received) || received < 0) problems.push(`${at}: check the quantities.`);
    else lines.push(line);
  });
  return { lines, problems };
}

export async function addLines(db, grnId, lines) {
  for (const l of lines) {
    await db.query(
      `INSERT INTO grn_lines (grn_id, sku, barcode, name, brand, category, size, colour, invoiced_qty, received_qty, unit_cost, selling_price)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
      [grnId, l.sku, l.barcode, l.name, l.brand, l.category, l.size, l.colour, l.invoiced, l.received, l.cost, l.price ?? null]
    );
  }
}

// Finds the variant a line is for: by SKU, then by barcode (either code against either field).
async function findVariant(db, l) {
  const codes = [l.sku, l.barcode].filter(Boolean);
  for (const c of codes) {
    const { rows } = await db.query('SELECT id FROM product_variants WHERE lower(sku) = lower($1) OR barcode = $1 LIMIT 1', [c]);
    if (rows[0]) return rows[0].id;
    // A shop barcode scanned off one of our own tags.
    const tagId = variantIdFromShopCode(c);
    if (tagId) {
      const { rows: tagged } = await db.query('SELECT id FROM product_variants WHERE id = $1', [tagId]);
      if (tagged[0]) return tagged[0].id;
    }
  }
  return null;
}

// Posts a draft GRN: matches or creates every line's product and adds what was received to stock.
// Returns { received, created, shortageQty, shortageValue }.
export async function postGrn({ grnId, user }) {
  return tx(async (db) => {
    const { rows } = await db.query('SELECT * FROM grns WHERE id = $1 FOR UPDATE', [grnId]);
    const g = rows[0];
    if (!g) throw new GrnRefused('That GRN no longer exists.');
    if (g.status !== 'DRAFT') throw new GrnRefused('This GRN is already posted.');
    const { rows: lines } = await db.query('SELECT * FROM grn_lines WHERE grn_id = $1 ORDER BY id', [grnId]);
    if (lines.length === 0) throw new GrnRefused('Add the invoice lines first.');
    const no = grnNo(grnId);
    const productIds = new Map();
    let received = 0;
    let created = 0;
    let shortageQty = 0;
    let shortageValue = 0;
    for (const l of lines) {
      let variantId = await findVariant(db, l);
      let createdProduct = false;
      if (!variantId) {
        // A new product, grouped like the CSV import: the same name and brand make one product.
        const key = `${l.name.toLowerCase()}|${l.brand.toLowerCase()}`;
        let productId = productIds.get(key);
        if (!productId) {
          const { rows: found } = await db.query('SELECT id FROM products WHERE lower(name) = lower($1) AND lower(brand) = lower($2) LIMIT 1', [l.name, l.brand]);
          productId = found[0]?.id;
          if (!productId) {
            if (l.selling_price === null) throw new GrnRefused(`${l.sku} is a new product and needs a selling price.`);
            const { rows: p } = await db.query(
              'INSERT INTO products (name, brand, category, price, cost, created_by) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id',
              [l.name, l.brand, l.category, l.selling_price, Math.round(Number(l.unit_cost)), user.id]
            );
            productId = p[0].id;
          }
          productIds.set(key, productId);
        }
        const { rows: prod } = await db.query('SELECT price FROM products WHERE id = $1', [productId]);
        const ownPrice = l.selling_price !== null && Number(l.selling_price) !== Number(prod[0].price) ? l.selling_price : null;
        try {
          const { rows: v } = await db.query(
            'INSERT INTO product_variants (product_id, size, colour, sku, barcode, price) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id',
            [productId, l.size, l.colour, l.sku || (await makeSku(db, productId, l.size, l.colour)), l.barcode || null, ownPrice]
          );
          variantId = v[0].id;
        } catch (e) {
          if (e.code === '23505') throw new GrnRefused(`Barcode ${l.barcode} on ${l.sku} is already on another item.`);
          throw e;
        }
        createdProduct = true;
        created++;
      }
      if (l.received_qty > 0) {
        await moveStock(db, { variantId, qty: l.received_qty, kind: 'RECEIVE', grnId, note: `${no} · invoice ${g.invoice_no}`, userId: user.id });
      }
      // The latest cost from the supplier becomes the product's cost (whole rupees, as stored on products).
      await db.query('UPDATE products SET cost = $1, updated_at = now() WHERE id = (SELECT product_id FROM product_variants WHERE id = $2)', [Math.round(Number(l.unit_cost)), variantId]);
      await db.query('UPDATE grn_lines SET variant_id = $1, created_product = $2 WHERE id = $3', [variantId, createdProduct, l.id]);
      received += l.received_qty;
      const short = Math.max(l.invoiced_qty - l.received_qty, 0);
      shortageQty += short;
      shortageValue = cents(shortageValue + short * Number(l.unit_cost));
    }
    await db.query(
      "UPDATE grns SET status = 'POSTED', posted_by = $1, posted_at = now(), claim_status = $2 WHERE id = $3",
      [user.id, shortageQty > 0 ? 'OPEN' : 'NONE', grnId]
    );
    return { received, created, shortageQty, shortageValue };
  });
}

// Owner: undoes a posted GRN's stock. Products it created stay in the catalogue (they may be on bills already).
export async function voidGrn({ grnId, user, reason }) {
  return tx(async (db) => {
    const { rows } = await db.query('SELECT * FROM grns WHERE id = $1 FOR UPDATE', [grnId]);
    const g = rows[0];
    if (!g) throw new GrnRefused('That GRN no longer exists.');
    if (g.status !== 'POSTED') throw new GrnRefused('Only a posted GRN can be voided. A draft can simply be deleted.');
    const { rows: moves } = await db.query("SELECT variant_id, qty FROM stock_moves WHERE grn_id = $1 AND kind = 'RECEIVE'", [grnId]);
    for (const m of moves) {
      await moveStock(db, { variantId: m.variant_id, qty: -m.qty, kind: 'ADJUST', grnId, note: `Void ${grnNo(grnId)}`, userId: user.id });
    }
    await db.query("UPDATE grns SET status = 'VOID', voided_by = $1, voided_at = now(), void_reason = $2, claim_status = 'NONE' WHERE id = $3", [user.id, reason, grnId]);
    return { lines: moves.length, units: moves.reduce((a, m) => a + m.qty, 0) };
  });
}

// Totals for one GRN, or for every GRN when no id is given (keyed by id).
export const GRN_TOTALS_SQL = `
  SELECT l.grn_id,
    count(*)::int AS lines,
    COALESCE(sum(l.invoiced_qty), 0)::int AS invoiced_qty,
    COALESCE(sum(l.received_qty), 0)::int AS received_qty,
    COALESCE(sum(GREATEST(l.invoiced_qty - l.received_qty, 0)), 0)::int AS short_qty,
    COALESCE(sum(GREATEST(l.received_qty - l.invoiced_qty, 0)), 0)::int AS over_qty,
    COALESCE(sum(round(l.invoiced_qty * l.unit_cost, 2)), 0)::numeric AS invoiced_value,
    COALESCE(sum(round(l.received_qty * l.unit_cost, 2)), 0)::numeric AS received_value,
    COALESCE(sum(round(GREATEST(l.invoiced_qty - l.received_qty, 0) * l.unit_cost, 2)), 0)::numeric AS short_value
  FROM grn_lines l`;

export async function grnTotals(grnId) {
  const { rows } = await q(`${GRN_TOTALS_SQL} WHERE l.grn_id = $1 GROUP BY l.grn_id`, [grnId]);
  const t = rows[0] || { lines: 0, invoiced_qty: 0, received_qty: 0, short_qty: 0, over_qty: 0, invoiced_value: 0, received_value: 0, short_value: 0 };
  return { ...t, invoiced_value: Number(t.invoiced_value), received_value: Number(t.received_value), short_value: Number(t.short_value) };
}

// "LKR 1,676,257.75": GRN money keeps the cents printed on supplier invoices.
export const lkr = (n) => `LKR ${Number(n || 0).toLocaleString('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
