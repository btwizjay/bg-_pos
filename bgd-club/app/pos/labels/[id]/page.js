import { notFound, redirect } from 'next/navigation';
import { q } from '@/lib/db';
import { getUser } from '@/lib/auth';
import { tagCode } from '@/lib/pos-calc';
import LabelTools from './LabelTools';
import LabelSheet from '../LabelSheet';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Labels | Branded Gallery Dept.', robots: { index: false, follow: false } };

// Price labels for a product's tags: one per unit in stock by default, or as many as asked.
export default async function Labels({ params, searchParams }) {
  const user = await getUser();
  if (!user) redirect('/admin/login?next=/pos');
  const id = Number((await params).id);
  if (!Number.isInteger(id)) notFound();
  const sp = await searchParams;
  const [{ rows }, { rows: variants }] = await Promise.all([
    q('SELECT * FROM products WHERE id = $1', [id]),
    q('SELECT * FROM product_variants WHERE product_id = $1 AND active ORDER BY id', [id]),
  ]);
  const p = rows[0];
  if (!p) notFound();
  // ?each=2 prints two of every variant; without it, one per unit in stock (at least one).
  const each = sp.each ? Math.min(Math.max(Number(sp.each) || 1, 1), 50) : null;
  const only = sp.v ? Number(sp.v) : null;
  const layout = ['receipt', 'receipt-qr'].includes(sp.layout) ? sp.layout : 'zebra';
  const labels = [];
  for (const v of variants.filter((x) => !only || x.id === only)) {
    const n = each ?? Math.min(Math.max(v.stock, 1), 50);
    for (let i = 0; i < n; i++) {
      labels.push({ key: `${v.id}-${i}`, name: p.name, variant: [v.size, v.colour].filter(Boolean).join(' · '), price: v.price ?? p.price, code: tagCode(v), sku: v.sku, store: p.kind === 'UNBRANDED' ? 'Branded Gallery Dept.' : undefined });
    }
  }
  return (
    <main className="tk-page">
      <LabelTools labels={labels.map(({ name, variant, price, code, sku, store }) => ({ name, variant, price: Number(price), code, sku, store }))} base={`/pos/labels/${id}`} variants={variants.map((v) => ({ id: v.id, label: [v.size, v.colour].filter(Boolean).join(' · ') || v.sku }))} each={each} only={only} layout={layout} count={labels.length} />
      <LabelSheet labels={labels} layout={layout} />
    </main>
  );
}
