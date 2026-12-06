import { redirect } from 'next/navigation';
import { q } from '@/lib/db';
import { getUser } from '@/lib/auth';
import { tagCode } from '@/lib/pos-calc';
import LabelTools from '../[id]/LabelTools';
import LabelSheet from '../LabelSheet';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Stock labels | Branded Gallery Dept.', robots: { index: false, follow: false } };

const MAX = 3000;

// Price labels for the stock on the shelves: one per unit in stock of every variant on sale, optionally only
// one brand, category or search (the Products page passes its filter). For tagging stock that came in by import.
export default async function StockLabels({ searchParams }) {
  const user = await getUser();
  if (!user) redirect('/admin/login?next=/pos');
  const sp = await searchParams;
  const f = { q: String(sp.q || '').trim().slice(0, 80), brand: String(sp.brand || '').slice(0, 60), category: String(sp.category || '').slice(0, 60) };
  const where = ['p.active', 'v.active', 'v.stock > 0'];
  const params = [];
  if (f.q) { params.push(`%${f.q}%`); where.push(`(p.name ILIKE $${params.length} OR p.brand ILIKE $${params.length} OR v.sku ILIKE $${params.length} OR v.barcode ILIKE $${params.length})`); }
  if (f.brand) { params.push(f.brand); where.push(`p.brand = $${params.length}`); }
  if (f.category) { params.push(f.category); where.push(`p.category = $${params.length}`); }
  const { rows: brands } = await q(
    `SELECT p.brand, sum(v.stock)::int AS pieces FROM product_variants v JOIN products p ON p.id = v.product_id
     WHERE p.active AND v.active AND v.stock > 0 AND p.brand <> '' GROUP BY p.brand ORDER BY p.brand`
  );
  const { rows } = await q(
    `SELECT v.id, v.size, v.colour, v.sku, v.barcode, v.stock, COALESCE(v.price, p.price) AS price, p.name, p.kind
     FROM product_variants v JOIN products p ON p.id = v.product_id WHERE ${where.join(' AND ')} ORDER BY p.brand, p.name, v.id`,
    params
  );
  const each = sp.each ? Math.min(Math.max(Number(sp.each) || 1, 1), 20) : null;
  const layout = ['receipt', 'receipt-qr'].includes(sp.layout) ? sp.layout : 'zebra';
  const labels = [];
  for (const v of rows) {
    const n = each ?? v.stock;
    for (let i = 0; i < n && labels.length < MAX; i++) {
      labels.push({ key: `${v.id}-${i}`, name: v.name, variant: [v.size, v.colour].filter(Boolean).join(' · '), price: v.price, code: tagCode(v), sku: v.sku, store: v.kind === 'UNBRANDED' ? 'Branded Gallery Dept.' : undefined });
    }
  }
  const base = `/pos/labels/stock${Object.values(f).some(Boolean) ? `?${new URLSearchParams(Object.entries(f).filter(([, v]) => v))}` : ''}`;
  const what = [f.brand, f.category, f.q && `"${f.q}"`].filter(Boolean).join(', ') || 'all stock';
  return (
    <main className="tk-page">
      <LabelTools brands={brands} brand={f.brand} labels={labels.map(({ name, variant, price, code, sku, store }) => ({ name, variant, price: Number(price), code, sku, store }))} base={base} each={each} layout={layout} count={labels.length} perUnitLabel={`One per unit in stock (${what})`} />
      {labels.length >= MAX && <p className="tk-small" style={{ padding: '0 16px' }}>Showing the first {MAX} labels. Choose a brand on the Products page to print the rest.</p>}
      <LabelSheet labels={labels} layout={layout} />
    </main>
  );
}
