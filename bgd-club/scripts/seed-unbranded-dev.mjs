// Development only: a few demo unbranded styles with stock, so the screens have something to show.
// Usage: npm run db:seed-unbranded-dev
// Refuses to run unless DATABASE_URL points at a database on this computer, so it can never touch production.
const url = process.env.DATABASE_URL || '';
let host = '';
try { host = new URL(url).hostname; } catch { /* not a URL */ }
if (process.env.NODE_ENV === 'production' || !['localhost', '127.0.0.1', '::1', ''].includes(host) || /neon|supabase|vercel|amazonaws/i.test(url)) {
  console.error('Refusing: the demo seed only runs against a local development database.');
  process.exit(1);
}

const { tx, q, pool } = await import('../lib/db.js');
const { createStyle, intake } = await import('../lib/unbranded.js');

const cat = async (code) => (await q('SELECT id FROM unbranded_categories WHERE code = $1', [code])).rows[0]?.id;
const demos = [
  { style: { name: 'DEMO Linen Shirt Short Sleeve', categoryId: await cat('SHT'), floor: 'MENS', price: 3490, cost: 1800 },
    cells: [['M', 'White', 4], ['L', 'White', 3], ['XL', 'White', 2], ['M', 'Navy', 3], ['L', 'Navy', 2]] },
  { style: { name: 'DEMO Slim Fit Denim', categoryId: await cat('DNM'), floor: 'MENS', price: 5990, cost: 3200 },
    cells: [['30', 'Blue', 2], ['32', 'Blue', 4], ['34', 'Blue', 3], ['36', 'Blue', 1]] },
  { style: { name: 'DEMO Floral Ladies Top', categoryId: await cat('LTP'), floor: 'LADIES', price: 2790, cost: '' },
    cells: [['S', 'Pink', 3], ['M', 'Pink', 4], ['L', 'Pink', 2]] },
];

for (const d of demos) {
  const { rows } = await q("SELECT id FROM products WHERE kind = 'UNBRANDED' AND name = $1", [d.style.name]);
  if (rows[0]) { console.log(`Already there: ${d.style.name}`); continue; }
  const made = await tx((db) => createStyle(db, d.style, null));
  const r = await intake({ productId: made.id, userId: null, cells: d.cells.map(([size, colour, qty]) => ({ size, colour, qty })) });
  console.log(`Added style ${made.styleNo}: ${d.style.name}, ${r.units} pcs in ${r.lines.length} sizes/colours`);
}
await pool.end();
