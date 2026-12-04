import { makeSku, moveStock } from './pos';

const clean = (v, max = 120) => String(v ?? '').trim().replace(/\s+/g, ' ').slice(0, max);
const money = (v) => Math.round(Number(String(v ?? '').replace(/[^\d.]/g, '')) || 0);

// "S, M, L" or "S/M/L" as a list, without blanks or repeats.
export function splitList(text) {
  return [...new Set(String(text || '').split(/[,/|\n]/).map((s) => clean(s, 30)).filter(Boolean))];
}

// A small CSV reader: commas or semicolons, quoted fields with "" for a quote, CRLF or LF. Returns rows of strings.
export function parseCsv(text) {
  const src = String(text || '').replace(/^﻿/, '');
  const firstLine = src.split(/\r?\n/, 1)[0] || '';
  const sep = (firstLine.match(/;/g) || []).length > (firstLine.match(/,/g) || []).length ? ';' : ',';
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') { field += '"'; i++; }
      else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"' && field === '') quoted = true;
    else if (ch === sep) { row.push(field); field = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.some((c) => c.trim() !== '')) rows.push(row);
      row = [];
    } else field += ch;
  }
  row.push(field);
  if (row.some((c) => c.trim() !== '')) rows.push(row);
  return rows;
}

const HEADERS = {
  name: ['name', 'product', 'product name', 'item', 'item name', 'description'],
  brand: ['brand'],
  category: ['category', 'type', 'department'],
  size: ['size'],
  colour: ['colour', 'color'],
  sku: ['sku', 'code', 'item code', 'product code'],
  barcode: ['barcode', 'ean', 'upc'],
  price: ['price', 'selling price', 'retail price', 'mrp'],
  cost: ['cost', 'cost price', 'buying price'],
  stock: ['stock', 'qty', 'quantity', 'on hand'],
};

// Turns CSV rows into items keyed by the columns above. The first row must be the header.
// Returns { items, problems, columns }.
export function readProductRows(rows) {
  if (rows.length < 2) return { items: [], problems: ['The file needs a header row and at least one product.'], columns: [] };
  const header = rows[0].map((h) => clean(h, 40).toLowerCase());
  const col = {};
  for (const [key, names] of Object.entries(HEADERS)) {
    const i = header.findIndex((h) => names.includes(h));
    if (i >= 0) col[key] = i;
  }
  if (col.name === undefined) return { items: [], problems: ['No "name" column. The header row needs at least name and price.'], columns: Object.keys(col) };
  const items = [];
  const problems = [];
  rows.slice(1).forEach((r, n) => {
    const get = (k) => (col[k] === undefined ? '' : r[col[k]] ?? '');
    const item = {
      line: n + 2,
      name: clean(get('name'), 120),
      brand: clean(get('brand'), 60),
      category: clean(get('category'), 60),
      size: clean(get('size'), 30),
      colour: clean(get('colour'), 30),
      sku: clean(get('sku'), 40),
      barcode: clean(get('barcode'), 60).replace(/\s/g, ''),
      price: money(get('price')),
      cost: money(get('cost')),
      stock: col.stock === undefined || String(get('stock')).trim() === '' ? null : Math.round(Number(String(get('stock')).replace(/[^\d.-]/g, '')) || 0),
    };
    if (!item.name) problems.push(`Line ${item.line}: no name, skipped.`);
    else items.push(item);
  });
  return { items, problems, columns: Object.keys(col) };
}

// Imports items into the catalogue. Rows with the same name and brand become one product with a variant per row.
// A row whose SKU already exists updates that variant; a stock figure sets the count (recorded as a stock count).
// Run inside tx(). Returns { products, created, updated, problems }.
export async function importProducts(db, items, userId) {
  const problems = [];
  let created = 0;
  let updated = 0;
  const productIds = new Map();
  for (const it of items) {
    try {
      await db.query('SAVEPOINT row');
      const key = `${it.name.toLowerCase()}|${it.brand.toLowerCase()}`;
      let productId = productIds.get(key);
      if (!productId) {
        const { rows } = await db.query('SELECT id FROM products WHERE lower(name) = lower($1) AND lower(brand) = lower($2) LIMIT 1', [it.name, it.brand]);
        if (rows[0]) {
          productId = rows[0].id;
          if (it.category) await db.query('UPDATE products SET category = $1, updated_at = now() WHERE id = $2 AND category = \'\'', [it.category, productId]);
        } else {
          const { rows: added } = await db.query('INSERT INTO products (name, brand, category, price, cost, created_by) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id', [it.name, it.brand, it.category, it.price, it.cost, userId]);
          productId = added[0].id;
        }
        productIds.set(key, productId);
      }
      const { rows: prod } = await db.query('SELECT price FROM products WHERE id = $1', [productId]);
      // A row priced differently from its product keeps its own price.
      const ownPrice = it.price && it.price !== Number(prod[0].price) ? it.price : null;
      // By SKU; a row without one matches the product's variant of the same size and colour, so importing the
      // same file twice never makes duplicates.
      const existing = it.sku
        ? (await db.query('SELECT id, stock FROM product_variants WHERE lower(sku) = lower($1)', [it.sku])).rows[0]
        : (await db.query('SELECT id, stock FROM product_variants WHERE product_id = $1 AND lower(size) = lower($2) AND lower(colour) = lower($3) ORDER BY id LIMIT 1', [productId, it.size, it.colour])).rows[0];
      let variantId;
      let stockBefore = 0;
      if (existing) {
        variantId = existing.id;
        stockBefore = existing.stock;
        await db.query('UPDATE product_variants SET product_id = $1, size = $2, colour = $3, barcode = COALESCE($4, barcode), price = $5 WHERE id = $6',
          [productId, it.size, it.colour, it.barcode || null, ownPrice, variantId]);
        updated++;
      } else {
        const sku = it.sku || (await makeSku(db, productId, it.size, it.colour));
        const { rows: v } = await db.query('INSERT INTO product_variants (product_id, size, colour, sku, barcode, price) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id',
          [productId, it.size, it.colour, sku, it.barcode || null, ownPrice]);
        variantId = v[0].id;
        created++;
      }
      if (it.stock !== null && it.stock !== stockBefore) {
        await moveStock(db, { variantId, qty: it.stock - stockBefore, kind: existing ? 'ADJUST' : 'RECEIVE', note: 'Imported', userId });
      }
      await db.query('RELEASE SAVEPOINT row');
    } catch (e) {
      await db.query('ROLLBACK TO SAVEPOINT row');
      if (e.code === '23505') problems.push(`Line ${it.line}: barcode ${it.barcode} is already on another item, skipped.`);
      else throw e;
    }
  }
  return { products: productIds.size, created, updated, problems };
}
