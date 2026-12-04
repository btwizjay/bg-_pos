import { notFound, redirect } from 'next/navigation';
import { q } from '@/lib/db';
import { getUser } from '@/lib/auth';
import { rs } from '@/lib/format';
import { codeQrSvg } from '@/lib/qr';
import LabelTools from './LabelTools';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Labels | Branded Gallery Dept.', robots: { index: false, follow: false } };

// Price labels for a product's tags: one per unit in stock by default, or as many as asked. Each carries a QR
// code of the variant's barcode (or SKU), which the till's scanner reads like any barcode.
// Printed on the receipt printer, one 72 mm label under the next; cut between them.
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
  const list = variants.filter((v) => !only || v.id === only);
  const labels = [];
  for (const v of list) {
    const code = v.barcode || v.sku;
    const qr = await codeQrSvg(code);
    const n = each ?? Math.min(Math.max(v.stock, 1), 50);
    for (let i = 0; i < n; i++) labels.push({ key: `${v.id}-${i}`, v, code, qr });
  }
  return (
    <main className="tk-page">
      <LabelTools productId={id} variants={variants.map((v) => ({ id: v.id, label: [v.size, v.colour].filter(Boolean).join(' · ') || v.sku }))} each={each} only={only} count={labels.length} />
      <div className="labels">
        {labels.map(({ key, v, code, qr }) => (
          <article key={key} className="label">
            <div className="label-qr" dangerouslySetInnerHTML={{ __html: qr }} />
            <div className="label-text">
              <p className="label-shop">Branded Gallery Dept.</p>
              <p className="label-name">{p.name}</p>
              <p className="label-var">{[v.size, v.colour].filter(Boolean).join(' · ')}</p>
              <p className="label-price">{rs(v.price ?? p.price)}</p>
              <p className="label-code">{code}</p>
            </div>
          </article>
        ))}
      </div>
    </main>
  );
}
