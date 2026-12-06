import { notFound, redirect } from 'next/navigation';
import { q } from '@/lib/db';
import { getUser } from '@/lib/auth';
import { tagCode } from '@/lib/pos-calc';
import { grnNo } from '@/lib/grn';
import LabelTools from '../../[id]/LabelTools';
import LabelSheet from '../../LabelSheet';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'GRN labels | Branded Gallery Dept.', robots: { index: false, follow: false } };

// Price labels for a whole delivery: one per unit received on the GRN, in the order of its lines, at each
// item's current selling price. Only for a posted GRN, whose lines are linked to the catalogue.
export default async function GrnLabels({ params, searchParams }) {
  const user = await getUser();
  if (!user) redirect('/admin/login?next=/pos');
  const id = Number((await params).id);
  if (!Number.isInteger(id)) notFound();
  const sp = await searchParams;
  const { rows: g } = await q('SELECT id, status FROM grns WHERE id = $1', [id]);
  if (!g[0]) notFound();
  const { rows } = await q(
    `SELECT l.id, l.received_qty, v.id AS variant_id, v.size, v.colour, v.sku, v.barcode, COALESCE(v.price, p.price) AS price, p.name
     FROM grn_lines l JOIN product_variants v ON v.id = l.variant_id JOIN products p ON p.id = v.product_id
     WHERE l.grn_id = $1 AND l.received_qty > 0 ORDER BY l.id`,
    [id]
  );
  const each = sp.each ? Math.min(Math.max(Number(sp.each) || 1, 1), 50) : null;
  const layout = ['receipt', 'receipt-qr'].includes(sp.layout) ? sp.layout : 'zebra';
  const labels = [];
  for (const r of rows) {
    const n = each ?? Math.min(r.received_qty, 200);
    for (let i = 0; i < n; i++) {
      labels.push({ key: `${r.id}-${i}`, name: r.name, variant: [r.size, r.colour].filter(Boolean).join(' · '), price: r.price, code: tagCode({ id: r.variant_id, barcode: r.barcode }), sku: r.sku });
    }
  }
  return (
    <main className="tk-page">
      <LabelTools labels={labels.map(({ name, variant, price, code, sku, store }) => ({ name, variant, price: Number(price), code, sku, store }))} base={`/pos/labels/grn/${id}`} each={each} layout={layout} count={labels.length} perUnitLabel={`One per unit received on ${grnNo(id)}`} />
      {g[0].status !== 'POSTED' && <p className="tk-small" style={{ padding: 16 }}>Labels are ready once the GRN is posted.</p>}
      <LabelSheet labels={labels} layout={layout} />
    </main>
  );
}
