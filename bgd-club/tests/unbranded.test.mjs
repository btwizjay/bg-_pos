// Unbranded collection tests. They run against the development database (DATABASE_URL in .env) and create
// their own users, shifts and products, each tagged with a unique suffix. Never point them at production.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';

const { ean13Check, isEan13, isInStoreEan13, unbrandedEan13, unbrandedSku, colourCode, shopCode, tagCode } = await import('../lib/pos-calc.js');
const { q, pool } = await import('../lib/db.js');
const pos = await import('../lib/pos.js');
const ub = await import('../lib/unbranded.js');
const { signApproval, managerForLogin } = await import('../lib/approval.js');
const bcrypt = (await import('bcryptjs')).default;
const { getSettings } = await import('../lib/settings.js');
const { kindSplit, unbrandedStock } = await import('../lib/reports.js');

if (/neon|supabase|vercel|amazonaws|render\.com/i.test(process.env.DATABASE_URL || '')) {
  throw new Error('These tests write to the database: point DATABASE_URL at the development database.');
}

const tag = Date.now().toString(36);
const settings = await getSettings();
const one = async (sql, p) => (await q(sql, p)).rows[0];
const cashier = await one(`INSERT INTO users (name,email,password_hash,role) VALUES ('UB Cashier', $1, 'x', 'STAFF') RETURNING *`, [`ubc-${tag}@test.local`]);
const manager = await one(`INSERT INTO users (name,email,password_hash,role) VALUES ('UB Manager', $1, $2, 'MANAGER') RETURNING *`, [`ubm-${tag}@test.local`, await bcrypt.hash('manager-pass-123', 4)]);
await pos.openShift({ userId: cashier.id, float: 0 });
const shirts = await one("SELECT * FROM unbranded_categories WHERE code = 'SHT'");
const sale = (lines, extra = {}) => pos.completeSale({
  user: cashier, settings: { ...settings, ...extra }, foundingTierId: settings.founding_tier_id,
  cart: { lines, pay: { cashTendered: 10000000 } },
});

after(async () => {
  await q('UPDATE shifts SET closed_at = now(), counted_cash = 0, expected_cash = 0 WHERE user_id = $1 AND closed_at IS NULL', [cashier.id]);
  await q('UPDATE users SET active = FALSE WHERE id = ANY($1)', [[cashier.id, manager.id]]);
  await pool.end();
});

test('EAN-13 check digit matches real barcodes and the in-store range', () => {
  assert.equal(ean13Check('400638133393'), '1'); // 4006381333931, a published EAN-13
  assert.equal(ean13Check('590123412345'), '7'); // 5901234123457
  assert.ok(isEan13('4006381333931'));
  assert.ok(!isEan13('4006381333932'));
  for (const n of [1, 42, 999, 1234567890, 9999999999]) {
    const code = unbrandedEan13(n);
    assert.equal(code.length, 13);
    assert.ok(code.startsWith('29'));
    assert.ok(isEan13(code) && isInStoreEan13(code));
  }
  assert.ok(!isInStoreEan13('4006381333931'), 'a maker EAN is never in-store');
  assert.equal(unbrandedEan13(42), '2900000000421');
  assert.throws(() => unbrandedEan13(0));
  // The shop's 12-digit tag codes for branded items are a different length, so they can never be equal.
  assert.equal(shopCode(42).length, 12);
  assert.equal(tagCode({ id: 9, barcode: '2900000000421' }), '2900000000421', 'labels print the EAN-13 itself');
});

test('readable SKUs', () => {
  assert.equal(unbrandedSku('SHT', 42, 'M', 'Black'), 'UB-SHT-0042-M-BLK');
  assert.equal(unbrandedSku('DNM', 7, '32', ''), 'UB-DNM-0007-32');
  assert.equal(colourCode('Navy'), 'NVY');
});

test('barcodes are unique and skip numbers already in use', async () => {
  const a = await ub.allocateBarcode({ query: (s, p) => q(s, p) });
  const b = await ub.allocateBarcode({ query: (s, p) => q(s, p) });
  assert.notEqual(a, b);
  // Put the next number on an item by hand: allocation must skip it.
  const { rows } = await q("SELECT last_value FROM unbranded_barcode_seq");
  const next = unbrandedEan13(Number(rows[0].last_value) + 1);
  const p = await one("INSERT INTO products (name, price) VALUES ($1, 100) RETURNING id", [`Clash test ${tag}`]);
  await q('INSERT INTO product_variants (product_id, sku, barcode) VALUES ($1,$2,$3)', [p.id, `CLASH-${tag}`, next]);
  const c = await ub.allocateBarcode({ query: (s, p2) => q(s, p2) });
  assert.notEqual(c, next);
  assert.ok(isInStoreEan13(c));
});

let style;
test('stock intake creates variants, primary barcodes, OPENING stock and queued labels', async () => {
  const { tx } = await import('../lib/db.js');
  style = await tx((db) => ub.createStyle(db, { name: `Linen Shirt ${tag}`, categoryId: shirts.id, floor: 'MENS', price: 4990, cost: 2500 }, manager.id));
  const r = await ub.intake({ productId: style.id, userId: manager.id, cells: [
    { size: 'M', colour: 'Black', qty: 3 }, { size: 'L', colour: 'Black', qty: 2 }, { size: 'M', colour: 'White', qty: 0 },
  ] });
  assert.equal(r.created, 2);
  assert.equal(r.units, 5);
  const vs = (await q('SELECT * FROM product_variants WHERE product_id = $1 ORDER BY id', [style.id])).rows;
  assert.equal(vs.length, 2, 'a cell with no quantity makes no variant');
  assert.equal(vs[0].sku, unbrandedSku('SHT', style.styleNo, 'M', 'Black'));
  assert.ok(isInStoreEan13(vs[0].barcode));
  const prim = (await q("SELECT code FROM variant_barcodes WHERE variant_id = $1 AND kind = 'PRIMARY'", [vs[0].id])).rows;
  assert.deepEqual(prim.map((x) => x.code), [vs[0].barcode]);
  const moves = (await q('SELECT kind, qty FROM stock_moves WHERE variant_id = $1', [vs[0].id])).rows;
  assert.deepEqual(moves, [{ kind: 'OPENING', qty: 3 }]);
  const labels = await one('SELECT sum(qty)::int AS n FROM label_queue WHERE variant_id = ANY($1) AND printed_at IS NULL', [vs.map((v) => v.id)]);
  assert.equal(labels.n, 5);
  // A second count of the same size and colour adds stock as a delivery, not another opening.
  const r2 = await ub.intake({ productId: style.id, userId: manager.id, cells: [{ size: 'm', colour: 'black', qty: 1 }] });
  assert.equal(r2.created, 0);
  assert.equal((await one('SELECT stock FROM product_variants WHERE id = $1', [vs[0].id])).stock, 4);
  assert.equal((await one("SELECT kind FROM stock_moves WHERE variant_id = $1 ORDER BY id DESC LIMIT 1", [vs[0].id])).kind, 'RECEIVE');
  await assert.rejects(ub.intake({ productId: style.id, userId: manager.id, cells: [] }), /Enter a quantity/);
});

test('learn-on-scan: an old sticker links to an unbranded item and then scans', async () => {
  const v = await one('SELECT id FROM product_variants WHERE product_id = $1 ORDER BY id LIMIT 1', [style.id]);
  const old = `OLD-${tag}-77`;
  assert.equal((await pos.findForTill(old)).exact, null);
  await ub.linkAlternate({ variantId: v.id, code: old, userId: manager.id });
  const found = await pos.findForTill(old);
  assert.equal(found.exact?.id, v.id);
  assert.equal(found.exact?.kind, 'UNBRANDED');
  await assert.rejects(ub.linkAlternate({ variantId: v.id, code: old, userId: manager.id }), /already on another item/);
  const branded = await one("SELECT v.id FROM product_variants v JOIN products p ON p.id = v.product_id WHERE p.kind = 'BRANDED' LIMIT 1");
  await assert.rejects(ub.linkAlternate({ variantId: branded.id, code: `OLD-${tag}-88`, userId: manager.id }), /only be linked to unbranded/);
  // Intake can link an old sticker to the one item being entered.
  const r = await ub.intake({ productId: style.id, userId: manager.id, altCode: `OLD-${tag}-99`, cells: [{ size: 'XL', colour: 'Navy', qty: 1 }] });
  assert.equal((await pos.findForTill(`OLD-${tag}-99`)).exact?.id, r.lines[0].variantId);
  await assert.rejects(ub.intake({ productId: style.id, userId: manager.id, altCode: `OLD-${tag}-98`, cells: [{ size: 'S', colour: 'Red', qty: 1 }, { size: 'M', colour: 'Red', qty: 1 }] }), /one size and colour only/);
});

test('manager login approves; a cashier or a wrong password does not', async () => {
  assert.equal((await managerForLogin(`UBM-${tag}@test.local`, 'manager-pass-123'))?.id, manager.id);
  assert.equal(await managerForLogin(`ubm-${tag}@test.local`, 'wrong'), null);
  await q('UPDATE users SET password_hash = $1 WHERE id = $2', [await bcrypt.hash('cashier-pass-123', 4), cashier.id]);
  assert.equal(await managerForLogin(`ubc-${tag}@test.local`, 'cashier-pass-123'), null, 'a cashier cannot approve');
});

test('unbranded sale records the line as UNBRANDED and reduces stock; a return keeps the kind', async () => {
  const v = await one('SELECT id, stock FROM product_variants WHERE product_id = $1 ORDER BY id LIMIT 1', [style.id]);
  const r = await sale([{ variantId: v.id, qty: 1 }]);
  const item = await one('SELECT * FROM sale_items WHERE sale_id = $1', [r.saleId]);
  assert.equal(item.item_kind, 'UNBRANDED');
  assert.equal(Number(item.unit_price), 4990);
  assert.equal((await one('SELECT stock FROM product_variants WHERE id = $1', [v.id])).stock, v.stock - 1);
  const back = await pos.returnSale({ user: cashier, saleId: r.saleId, items: [{ itemId: item.id, qty: 1 }], method: 'CASH', foundingTierId: settings.founding_tier_id });
  assert.equal((await one('SELECT item_kind FROM sale_items WHERE sale_id = $1', [back.saleId])).item_kind, 'UNBRANDED');
});

test('quick sale needs a valid manager approval and can be switched off', async () => {
  const token = await signApproval({ purpose: 'quick_sale', approverId: manager.id, categoryId: shirts.id, price: 1500, qty: 1 });
  const r = await sale([{ quick: true, categoryId: shirts.id, price: 1500, qty: 1, token }]);
  const item = await one('SELECT * FROM sale_items WHERE sale_id = $1', [r.saleId]);
  assert.equal(item.quick_sale, true);
  assert.equal(item.item_kind, 'UNBRANDED');
  assert.equal(item.approved_by, manager.id);
  assert.equal(item.sku, 'QS-SHT');
  await assert.rejects(sale([{ quick: true, categoryId: shirts.id, price: 2500, qty: 1, token }]), /approve it again/, 'a different price needs a new approval');
  await assert.rejects(sale([{ quick: true, categoryId: shirts.id, price: 1500, qty: 1, token: 'forged' }]), /approve it again/);
  await assert.rejects(sale([{ quick: true, categoryId: shirts.id, price: 1500, qty: 1, token }], { pos_quick_sale_enabled: '' }), /switched off/);
});

test('branded regression: a branded sale works exactly as before', async () => {
  const p = await one("INSERT INTO products (name, brand, price) VALUES ($1, 'PUMA', 7999) RETURNING id", [`Branded regression ${tag}`]);
  const v = await one("INSERT INTO product_variants (product_id, size, sku, barcode, stock) VALUES ($1, '04', $2, $3, 5) RETURNING id", [p.id, `BR-${tag}`, `19${String(Date.now()).slice(-11)}`]);
  assert.equal((await one('SELECT kind FROM products WHERE id = $1', [p.id])).kind, 'BRANDED', 'new products default to BRANDED');
  const f = await pos.findForTill(`BR-${tag}`);
  assert.equal(f.exact?.id, v.id);
  assert.equal(f.exact?.price, 7999);
  const r = await sale([{ variantId: v.id, qty: 2, discount: { type: 'pct', value: 5 } }]);
  const item = await one('SELECT * FROM sale_items WHERE sale_id = $1', [r.saleId]);
  assert.equal(item.item_kind, 'BRANDED');
  assert.equal(item.quick_sale, false);
  assert.equal(Number(item.total), 15198);
  assert.equal((await one('SELECT stock FROM product_variants WHERE id = $1', [v.id])).stock, 3);
  assert.equal((await one("SELECT kind FROM stock_moves WHERE variant_id = $1 ORDER BY id DESC LIMIT 1", [v.id])).kind, 'SALE');
});

test('reports split branded and unbranded lines, quick sales apart; stock report values', async () => {
  const bp = await one("INSERT INTO products (name, brand, price) VALUES ($1, 'AVI', 1000) RETURNING id", [`Split branded ${tag}`]);
  const bv = await one("INSERT INTO product_variants (product_id, sku, stock) VALUES ($1, $2, 10) RETURNING id", [bp.id, `SPB-${tag}`]);
  const uv = await one('SELECT id FROM product_variants WHERE product_id = $1 ORDER BY id LIMIT 1', [style.id]);
  const token = await signApproval({ purpose: 'quick_sale', approverId: manager.id, categoryId: shirts.id, price: 700, qty: 2 });
  const r = await sale([{ variantId: bv.id, qty: 2 }, { variantId: uv.id, qty: 1 }, { quick: true, categoryId: shirts.id, price: 700, qty: 2, token }]);
  const split = Object.fromEntries((await kindSplit('WHERE s.id = $1', [r.saleId])).map((k) => [k.kind, k]));
  assert.equal(split.BRANDED.sold, 2000);
  assert.equal(split.UNBRANDED.sold, 4990);
  assert.equal(split.QUICK.sold, 1400);
  assert.equal(split.QUICK.unitsOut, 2);
  // A return of the unbranded line shows as unbranded units back.
  const items = (await q('SELECT id, item_kind, quick_sale FROM sale_items WHERE sale_id = $1 ORDER BY id', [r.saleId])).rows;
  const ubItem = items.find((i) => i.item_kind === 'UNBRANDED' && !i.quick_sale);
  await pos.returnSale({ user: cashier, saleId: r.saleId, items: [{ itemId: ubItem.id, qty: 1 }], method: 'CASH', foundingTierId: settings.founding_tier_id });
  const after = Object.fromEntries((await kindSplit('WHERE (s.id = $1 OR s.original_sale_id = $1)', [r.saleId])).map((k) => [k.kind, k]));
  assert.equal(after.UNBRANDED.unitsBack, 1);
  assert.equal(after.UNBRANDED.net, 0);
  assert.equal(after.BRANDED.net, 2000);
  // Stock report: on hand x cost and x price.
  const rows = (await unbrandedStock()).filter((x) => x.product_id === style.id);
  const row = rows.find((x) => x.id === uv.id);
  assert.equal(row.atCost, Math.max(row.stock, 0) * 2500);
  assert.equal(row.atRetail, Math.max(row.stock, 0) * 4990);
});
