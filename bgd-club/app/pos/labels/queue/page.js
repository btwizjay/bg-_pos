import { redirect } from 'next/navigation';
import { q } from '@/lib/db';
import { getUser, isManager } from '@/lib/auth';
import { getSettings } from '@/lib/settings';
import { tagCode } from '@/lib/pos-calc';
import LabelTools from '../[id]/LabelTools';
import LabelSheet from '../LabelSheet';
import QueueDone from './QueueDone';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Labels to print | Branded Gallery Dept.', robots: { index: false, follow: false } };

// Managers: every label queued by a stock intake or a reprint, oldest first, until it is marked printed.
export default async function LabelQueue() {
  const user = await getUser();
  if (!user) redirect('/admin/login?next=/pos/labels/queue');
  if (!isManager(user)) redirect('/admin?err=Only+a+manager+can+print+labels');
  const s = await getSettings();
  const { rows } = await q(
    `SELECT l.id AS queue_id, l.qty, v.id, v.size, v.colour, v.sku, v.barcode, COALESCE(v.price, p.price) AS price, p.name, p.kind
     FROM label_queue l JOIN product_variants v ON v.id = l.variant_id JOIN products p ON p.id = v.product_id
     WHERE l.printed_at IS NULL ORDER BY l.created_at, l.id LIMIT 1000`
  );
  const store = s.pos_shop_name || 'Branded Gallery Dept.';
  const labels = [];
  for (const r of rows) {
    for (let i = 0; i < Math.min(r.qty, 500); i++) {
      labels.push({ key: `${r.queue_id}-${i}`, name: r.name, variant: [r.size, r.colour].filter(Boolean).join(' · '), price: Number(r.price), code: tagCode(r), sku: r.sku, store: r.kind === 'UNBRANDED' ? store : undefined });
    }
  }
  return (
    <main className="tk-page">
      <LabelTools base="/pos/labels/queue" layout="zebra" count={labels.length} perUnitLabel="As queued" labels={labels.map(({ name, variant, price, code, sku, store: st }) => ({ name, variant, price, code, sku, store: st }))} />
      <QueueDone ids={rows.map((r) => r.queue_id)} count={labels.length} />
      {labels.length === 0 ? <p className="tk-small" style={{ padding: 24 }}>Nothing waiting. Labels appear here after a stock intake, or from Reprint on a style.</p> : <LabelSheet labels={labels} layout="zebra" />}
    </main>
  );
}
