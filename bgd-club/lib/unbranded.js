import { q, tx } from './db';
import { moveStock } from './pos';
import { unbrandedEan13, unbrandedSku } from './pos-calc';

// The unbranded collection: the shop's own clothing, created here (there is no data from the old POS).
// A style is a product with kind UNBRANDED; each size and colour is a variant with a PRIMARY in-store EAN-13
// and, optionally, ALTERNATE barcodes from old-system stickers.

export class UnbrandedRefused extends Error {}

const clean = (v, max = 120) => String(v ?? '').trim().replace(/\s+/g, ' ').slice(0, max);
const money = (v) => Math.max(Math.round(Number(String(v ?? '').replace(/[^\d.]/g, '')) || 0), 0);
export const FLOORS = { LADIES: 'Ladies floor', MENS: "Men's floor" };

/* ---------- Categories ---------- */

export async function listCategories({ all = false } = {}) {
  const { rows } = await q(`SELECT * FROM unbranded_categories ${all ? '' : 'WHERE active'} ORDER BY sort_order, name`);
  return rows;
}

export async function saveCategory({ id, name, code, active = true, sortOrder = 0 }) {
  const n = clean(name, 40);
  const c = String(code || '').toUpperCase().replace(/[^A-Z]/g, '');
  if (!n) throw new UnbrandedRefused('Give the category a name.');
  if (c.length !== 3) throw new UnbrandedRefused('The code is 3 letters, for example SHT.');
  try {
    if (id) await q('UPDATE unbranded_categories SET name=$1, code=$2, active=$3, sort_order=$4 WHERE id=$5', [n, c, active, sortOrder, id]);
    else await q('INSERT INTO unbranded_categories (name, code, active, sort_order) VALUES ($1,$2,$3,$4)', [n, c, active, sortOrder]);
  } catch (e) {
    if (e.code === '23505') throw new UnbrandedRefused(`A category called ${n} or with code ${c} already exists.`);
    throw e;
  }
  return { name: n, code: c };
}

/* ---------- Barcodes and SKUs ---------- */

// Is this code already used anywhere: a variant's barcode, any linked barcode, or a SKU?
export async function codeInUse(db, code) {
  const { rows } = await db.query(
    `SELECT 1 FROM product_variants WHERE barcode = $1 OR lower(sku) = lower($1)
     UNION ALL SELECT 1 FROM variant_barcodes WHERE code = $1 LIMIT 1`,
    [code]
  );
  return Boolean(rows[0]);
}

// The next free in-store EAN-13 (29 + sequence + check digit). The sequence never repeats; a number is skipped
// if something already uses it (for example a code typed in by hand).
export async function allocateBarcode(db) {
  for (let i = 0; i < 50; i++) {
    const { rows } = await db.query("SELECT nextval('unbranded_barcode_seq') AS n");
    const code = unbrandedEan13(Number(rows[0].n));
    if (!(await codeInUse(db, code))) return code;
  }
  throw new Error('Could not find a free barcode.');
}

async function freeSku(db, base) {
  for (let i = 0; i < 100; i++) {
    const sku = i ? `${base}-${i + 1}` : base;
    if (!(await codeInUse(db, sku))) return sku;
  }
  return `${base}-${Date.now()}`;
}

/* ---------- Styles ---------- */

function readStyle(input) {
  const s = {
    name: clean(input.name, 120),
    categoryId: Number(input.categoryId) || null,
    floor: input.floor === 'LADIES' || input.floor === 'MENS' ? input.floor : null,
    price: money(input.price),
    cost: String(input.cost ?? '').trim() === '' ? 0 : money(input.cost),
    photo: typeof input.photo === 'string' && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(input.photo) && input.photo.length < 400000 ? input.photo : null,
  };
  if (!s.name) throw new UnbrandedRefused('Give the style a name, for example Linen Shirt.');
  if (!s.categoryId) throw new UnbrandedRefused('Choose a category.');
  if (!s.price || s.price > 999999) throw new UnbrandedRefused('Enter the selling price.');
  return s;
}

// Creates an unbranded style (no variants yet). Returns { id, styleNo }.
export async function createStyle(db, input, userId) {
  const s = readStyle(input);
  const { rows: cat } = await db.query('SELECT name FROM unbranded_categories WHERE id = $1', [s.categoryId]);
  if (!cat[0]) throw new UnbrandedRefused('That category no longer exists.');
  const { rows } = await db.query(
    `INSERT INTO products (name, brand, category, price, cost, kind, style_no, floor, category_id, photo, created_by)
     VALUES ($1, '', $2, $3, $4, 'UNBRANDED', nextval('unbranded_style_seq'), $5, $6, $7, $8) RETURNING id, style_no`,
    [s.name, cat[0].name, s.price, s.cost, s.floor, s.categoryId, s.photo, userId]
  );
  return { id: rows[0].id, styleNo: rows[0].style_no };
}

export async function updateStyle(db, productId, input) {
  const s = readStyle(input);
  const { rows: cat } = await db.query('SELECT name FROM unbranded_categories WHERE id = $1', [s.categoryId]);
  if (!cat[0]) throw new UnbrandedRefused('That category no longer exists.');
  const keepPhoto = input.photo === undefined;
  await db.query(
    `UPDATE products SET name=$1, category=$2, price=$3, cost=$4, floor=$5, category_id=$6, photo=CASE WHEN $8 THEN photo ELSE $7 END, updated_at=now()
     WHERE id=$9 AND kind='UNBRANDED'`,
    [s.name, cat[0].name, s.price, s.cost, s.floor, s.categoryId, s.photo, keepPhoto, productId]
  );
}

// A new style like an existing one (same category, floor, prices, photo), named "... (copy)", with no stock.
// Returns { id, styleNo, sizes, colours } so the intake grid can open with the same sizes and colours.
export async function duplicateStyle(productId, userId) {
  return tx(async (db) => {
    const { rows } = await db.query("SELECT * FROM products WHERE id = $1 AND kind = 'UNBRANDED'", [productId]);
    const p = rows[0];
    if (!p) throw new UnbrandedRefused('That style could not be found.');
    const made = await createStyle(db, { name: `${p.name} (copy)`.slice(0, 120), categoryId: p.category_id, floor: p.floor, price: p.price, cost: p.cost, photo: p.photo }, userId);
    const { rows: vs } = await db.query('SELECT size, colour FROM product_variants WHERE product_id = $1 ORDER BY id', [productId]);
    return { ...made, sizes: [...new Set(vs.map((v) => v.size).filter(Boolean))], colours: [...new Set(vs.map((v) => v.colour).filter(Boolean))] };
  });
}

/* ---------- Stock intake ---------- */

// A stock count or delivery for one style: cells [{ size, colour, qty }]. Each cell with a quantity becomes a
// variant (made the first time, with a SKU and primary barcode), its stock goes up by the quantity (OPENING the
// first time, RECEIVE after), and that many labels are queued. altCode: an old-system sticker to link to the
// one cell entered. Returns { created, added, units, labels, lines }.
export async function intake({ productId, cells, userId, altCode = '' }) {
  const wanted = (Array.isArray(cells) ? cells : [])
    .map((c) => ({ size: clean(c.size, 20), colour: clean(c.colour, 30), qty: Math.floor(Number(c.qty) || 0) }))
    .filter((c) => c.qty > 0);
  if (wanted.length === 0) throw new UnbrandedRefused('Enter a quantity in at least one size and colour.');
  if (wanted.some((c) => c.qty > 10000)) throw new UnbrandedRefused('Check the quantities.');
  const alt = clean(altCode, 60).replace(/\s/g, '');
  if (alt && wanted.length !== 1) throw new UnbrandedRefused('To link an old sticker, enter one size and colour only.');
  const keys = wanted.map((c) => `${c.size.toLowerCase()}|${c.colour.toLowerCase()}`);
  if (new Set(keys).size !== keys.length) throw new UnbrandedRefused('A size and colour is entered twice.');

  return tx(async (db) => {
    const { rows } = await db.query(
      "SELECT p.*, c.code AS cat_code FROM products p LEFT JOIN unbranded_categories c ON c.id = p.category_id WHERE p.id = $1 AND p.kind = 'UNBRANDED' FOR UPDATE OF p",
      [productId]
    );
    const p = rows[0];
    if (!p) throw new UnbrandedRefused('That style could not be found.');
    if (alt && (await codeInUse(db, alt))) throw new UnbrandedRefused(`${alt} is already on another item.`);
    const out = { created: 0, added: 0, units: 0, labels: 0, lines: [] };
    for (const c of wanted) {
      const { rows: found } = await db.query(
        'SELECT id, sku, barcode, stock FROM product_variants WHERE product_id = $1 AND lower(size) = lower($2) AND lower(colour) = lower($3) ORDER BY id LIMIT 1 FOR UPDATE',
        [p.id, c.size, c.colour]
      );
      let v = found[0];
      const isNew = !v;
      if (isNew) {
        const sku = await freeSku(db, unbrandedSku(p.cat_code, p.style_no, c.size, c.colour));
        const barcode = await allocateBarcode(db);
        const { rows: made } = await db.query(
          'INSERT INTO product_variants (product_id, size, colour, sku, barcode) VALUES ($1,$2,$3,$4,$5) RETURNING id, sku, barcode, stock',
          [p.id, c.size, c.colour, sku, barcode]
        );
        v = made[0];
        await db.query("INSERT INTO variant_barcodes (variant_id, code, kind, created_by) VALUES ($1,$2,'PRIMARY',$3)", [v.id, barcode, userId]);
        out.created++;
      } else out.added++;
      await moveStock(db, { variantId: v.id, qty: c.qty, kind: isNew ? 'OPENING' : 'RECEIVE', note: isNew ? 'Opening stock (intake)' : 'Intake', userId });
      await db.query('INSERT INTO label_queue (variant_id, qty, created_by) VALUES ($1,$2,$3)', [v.id, c.qty, userId]);
      if (alt) await db.query("INSERT INTO variant_barcodes (variant_id, code, kind, created_by) VALUES ($1,$2,'ALTERNATE',$3)", [v.id, alt, userId]);
      out.units += c.qty;
      out.labels += c.qty;
      out.lines.push({ variantId: v.id, sku: v.sku, barcode: v.barcode, size: c.size, colour: c.colour, qty: c.qty, stock: v.stock + c.qty, isNew });
    }
    return { ...out, styleNo: p.style_no, name: p.name };
  });
}

/* ---------- Old-system stickers ---------- */

// Links a scanned old sticker to an unbranded variant as an ALTERNATE barcode, so it scans from now on.
export async function linkAlternate({ variantId, code, userId }) {
  const c = clean(code, 60).replace(/\s/g, '');
  if (!/^[\x21-\x7E]{3,60}$/.test(c)) throw new UnbrandedRefused('That does not look like a barcode. Scan the sticker again.');
  return tx(async (db) => {
    const { rows } = await db.query(
      "SELECT v.id, v.sku, v.size, v.colour, p.name, p.kind FROM product_variants v JOIN products p ON p.id = v.product_id WHERE v.id = $1",
      [Number(variantId)]
    );
    const v = rows[0];
    if (!v) throw new UnbrandedRefused('That item no longer exists.');
    if (v.kind !== 'UNBRANDED') throw new UnbrandedRefused('Old stickers can only be linked to unbranded items.');
    if (await codeInUse(db, c)) throw new UnbrandedRefused(`${c} is already on another item.`);
    await db.query("INSERT INTO variant_barcodes (variant_id, code, kind, created_by) VALUES ($1,$2,'ALTERNATE',$3)", [v.id, c, userId]);
    return { variantId: v.id, sku: v.sku, label: [v.name, v.size, v.colour].filter(Boolean).join(' · ') };
  });
}

export async function removeAlternate({ barcodeId }) {
  const { rows } = await q("DELETE FROM variant_barcodes WHERE id = $1 AND kind = 'ALTERNATE' RETURNING code, variant_id", [Number(barcodeId)]);
  return rows[0] || null;
}
