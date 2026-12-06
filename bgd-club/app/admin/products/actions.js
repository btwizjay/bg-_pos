'use server';

import { redirect } from 'next/navigation';
import { q, tx, logActivity } from '@/lib/db';
import { requireUser } from '@/lib/auth';
import { rs } from '@/lib/format';
import { makeSku, moveStock } from '@/lib/pos';
import { splitList, parseCsv, readProductRows, importProducts } from '@/lib/products';

const clean = (v, max = 120) => String(v ?? '').trim().replace(/\s+/g, ' ').slice(0, max);
const money = (v) => Math.round(Number(String(v ?? '').replace(/[^\d.]/g, '')) || 0);
const back = (path, key, msg) => redirect(`${path}${path.includes('?') ? '&' : '?'}${key}=${encodeURIComponent(msg)}`);

// Owner: a new product, with a variant for every size and colour given, or changes to an existing one.
export async function saveProduct(formData) {
  const user = await requireUser('OWNER');
  const id = formData.get('id') ? Number(formData.get('id')) : null;
  const path = id ? `/admin/products/${id}` : '/admin/products/new';
  const f = {
    name: clean(formData.get('name')),
    brand: clean(formData.get('brand'), 60),
    category: clean(formData.get('category'), 60),
    price: money(formData.get('price')),
    cost: money(formData.get('cost')),
    active: id ? formData.get('active') === 'on' : true,
    note: String(formData.get('note') ?? '').trim().replace(/\s+/g, ' ').slice(0, 500),
  };
  if (!f.name) back(path, 'err', 'Give the product a name.');
  if (f.price > 100000000) back(path, 'err', 'Check the price.');

  if (id) {
    await q('UPDATE products SET name=$1, brand=$2, category=$3, price=$4, cost=$5, active=$6, note=$7, updated_at=now() WHERE id=$8', [f.name, f.brand, f.category, f.price, f.cost, f.active, f.note, id]);
    await logActivity(user.id, 'product.updated', `${f.name} ${rs(f.price)}${f.active ? '' : ' (off sale)'}`);
    back(path, 'ok', 'Product saved.');
  }

  const sizes = splitList(formData.get('sizes'));
  const colours = splitList(formData.get('colours'));
  const stock = Math.round(Number(String(formData.get('stock') || '').replace(/[^\d-]/g, '')) || 0);
  const barcode = clean(formData.get('barcode'), 60).replace(/\s/g, '') || null;
  const sku = clean(formData.get('sku'), 40);
  const combos = (sizes.length ? sizes : ['']).flatMap((s) => (colours.length ? colours : ['']).map((c) => [s, c]));
  if (combos.length > 60) back(path, 'err', 'That makes more than 60 variants. Add fewer sizes or colours at once.');
  let newId;
  try {
    newId = await tx(async (db) => {
      const { rows } = await db.query('INSERT INTO products (name, brand, category, price, cost, created_by) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id', [f.name, f.brand, f.category, f.price, f.cost, user.id]);
      const pid = rows[0].id;
      for (const [size, colour] of combos) {
        // A single variant can take the SKU and barcode typed on the form; several get their own SKUs.
        const one = combos.length === 1;
        const code = one && sku ? sku : await makeSku(db, pid, size, colour);
        const { rows: v } = await db.query('INSERT INTO product_variants (product_id, size, colour, sku, barcode) VALUES ($1,$2,$3,$4,$5) RETURNING id', [pid, size, colour, code, one ? barcode : null]);
        if (stock) await moveStock(db, { variantId: v[0].id, qty: stock, kind: 'RECEIVE', note: 'Opening stock', userId: user.id });
      }
      return pid;
    });
  } catch (e) {
    if (e.code === '23505') back(path, 'err', 'That SKU or barcode is already on another item.');
    throw e;
  }
  await logActivity(user.id, 'product.created', `${f.name} ${rs(f.price)}, ${combos.length} ${combos.length === 1 ? 'variant' : 'variants'}`);
  back(`/admin/products/${newId}`, 'ok', `${f.name} added with ${combos.length} ${combos.length === 1 ? 'variant' : 'variants'}. Print labels for the tags below.`);
}

// Owner: add a variant to a product, or change one.
export async function saveVariant(formData) {
  const user = await requireUser('OWNER');
  const productId = Number(formData.get('product_id'));
  const id = formData.get('id') ? Number(formData.get('id')) : null;
  const path = `/admin/products/${productId}`;
  const size = clean(formData.get('size'), 30);
  const colour = clean(formData.get('colour'), 30);
  const barcode = clean(formData.get('barcode'), 60).replace(/\s/g, '') || null;
  const rawPrice = String(formData.get('price') ?? '').trim();
  const price = rawPrice === '' ? null : money(rawPrice);
  try {
    if (id) {
      const sku = clean(formData.get('sku'), 40);
      if (!sku) back(path, 'err', 'Every variant needs a SKU.');
      await q('UPDATE product_variants SET size=$1, colour=$2, sku=$3, barcode=$4, price=$5, active=$6 WHERE id=$7 AND product_id=$8',
        [size, colour, sku, barcode, price, formData.get('active') === 'on', id, productId]);
      await logActivity(user.id, 'product.variant_updated', `${sku}`);
      back(path, 'ok', 'Variant saved.');
    }
    const stock = Math.round(Number(String(formData.get('stock') || '').replace(/[^\d-]/g, '')) || 0);
    const sku = await tx(async (db) => {
      const code = clean(formData.get('sku'), 40) || (await makeSku(db, productId, size, colour));
      const { rows } = await db.query('INSERT INTO product_variants (product_id, size, colour, sku, barcode, price) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id', [productId, size, colour, code, barcode, price]);
      if (stock) await moveStock(db, { variantId: rows[0].id, qty: stock, kind: 'RECEIVE', note: 'Opening stock', userId: user.id });
      return code;
    });
    await logActivity(user.id, 'product.variant_added', sku);
    back(path, 'ok', `Variant ${sku} added.`);
  } catch (e) {
    if (e.code === '23505') back(path, 'err', 'That SKU or barcode is already on another item.');
    throw e;
  }
}

// Stock in from a delivery (everyone), or a count that sets the number on the shelf (owner).
export async function changeStock(formData) {
  const user = await requireUser('MANAGER');
  const productId = Number(formData.get('product_id'));
  const variantId = Number(formData.get('variant_id'));
  const path = `/admin/products/${productId}`;
  const mode = formData.get('mode') === 'count' ? 'count' : 'receive';
  const raw = String(formData.get('qty') ?? '').trim();
  const n = Math.round(Number(raw.replace(/[^\d-]/g, '')) || 0);
  const note = clean(formData.get('note'), 140);
  if (mode === 'count' && user.role !== 'OWNER') back(path, 'err', 'Only the owner can set a stock count. Use Received for a delivery.');
  if (raw === '' || (mode === 'receive' && n <= 0) || Math.abs(n) > 100000) back(path, 'err', mode === 'count' ? 'Enter the number counted on the shelf.' : 'Enter how many came in.');
  const r = await tx(async (db) => {
    const { rows } = await db.query('SELECT v.stock, v.sku FROM product_variants v WHERE v.id=$1 AND v.product_id=$2 FOR UPDATE', [variantId, productId]);
    if (!rows[0]) return null;
    const qty = mode === 'count' ? n - rows[0].stock : n;
    await moveStock(db, { variantId, qty, kind: mode === 'count' ? 'ADJUST' : 'RECEIVE', note: note || (mode === 'count' ? 'Stock count' : 'Delivery'), userId: user.id });
    return { sku: rows[0].sku, qty, stock: rows[0].stock + qty };
  });
  if (!r) back(path, 'err', 'That variant no longer exists.');
  await logActivity(user.id, mode === 'count' ? 'stock.counted' : 'stock.received', `${r.sku} ${r.qty > 0 ? '+' : ''}${r.qty}, now ${r.stock}${note ? ` (${note})` : ''}`);
  back(path, 'ok', `${r.sku}: ${r.stock} in stock.`);
}

// Owner: delete a product that was never sold. One with sales is taken off sale instead, to keep the bills.
export async function deleteProduct(formData) {
  const user = await requireUser('OWNER');
  const id = Number(formData.get('id'));
  const { rows } = await q('SELECT count(*)::int AS n FROM sale_items i JOIN product_variants v ON v.id = i.variant_id WHERE v.product_id = $1', [id]);
  if (rows[0].n > 0) back(`/admin/products/${id}`, 'err', 'This product is on past bills, so it cannot be deleted. Untick On sale to take it off the till instead.');
  const { rows: gone } = await q('DELETE FROM products WHERE id=$1 RETURNING name', [id]);
  await logActivity(user.id, 'product.deleted', gone[0]?.name || String(id));
  back('/admin/products', 'ok', `${gone[0]?.name || 'Product'} deleted.`);
}

// Owner: products from a CSV file (for example exported from the old till or a spreadsheet).
export async function importCsv(formData) {
  const user = await requireUser('OWNER');
  const file = formData.get('file');
  const path = '/admin/products/import';
  if (!file || typeof file === 'string' || file.size === 0) back(path, 'err', 'Choose a CSV file.');
  if (file.size > 5 * 1024 * 1024) back(path, 'err', 'The file is larger than 5 MB. Split it into smaller files.');
  const { items, problems } = readProductRows(parseCsv(await file.text()));
  if (items.length === 0) back(path, 'err', problems[0] || 'No products found in the file.');
  if (items.length > 5000) back(path, 'err', 'More than 5,000 rows. Split the file.');
  const r = await tx((db) => importProducts(db, items, user.id));
  const all = [...problems, ...r.problems];
  await logActivity(user.id, 'product.imported', `${items.length} rows: ${r.created} new variants, ${r.updated} updated, ${r.products} products${all.length ? `, ${all.length} skipped` : ''}`);
  const msg = `Imported ${items.length} rows: ${r.created} new variants and ${r.updated} updated, across ${r.products} products.${all.length ? ` Skipped: ${all.slice(0, 5).join(' ')}${all.length > 5 ? ` and ${all.length - 5} more.` : ''}` : ''}`;
  back(all.length ? path : '/admin/products', all.length ? 'err' : 'ok', msg);
}
