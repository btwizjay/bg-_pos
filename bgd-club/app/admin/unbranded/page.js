import Link from 'next/link';
import { q } from '@/lib/db';
import { requireUser } from '@/lib/auth';
import { rs } from '@/lib/format';
import { FLOORS } from '@/lib/unbranded';
import Flash from '../Flash';
import UnbrandedTabs from './UnbrandedTabs';

export const metadata = { title: 'Unbranded | Branded Gallery Dept. Console' };

// Managers: every unbranded style with its category, floor, price and stock.
export default async function UnbrandedStyles({ searchParams }) {
  await requireUser('MANAGER');
  const sp = await searchParams;
  const f = { q: String(sp.q || '').trim().slice(0, 80), cat: String(sp.cat || '').replace(/\D/g, ''), floor: ['LADIES', 'MENS'].includes(sp.floor) ? sp.floor : '' };
  const where = ["p.kind = 'UNBRANDED'"];
  const params = [];
  if (f.q) { params.push(`%${f.q}%`); where.push(`(p.name ILIKE $${params.length} OR EXISTS (SELECT 1 FROM product_variants x LEFT JOIN variant_barcodes b ON b.variant_id = x.id WHERE x.product_id = p.id AND (x.sku ILIKE $${params.length} OR b.code ILIKE $${params.length})))`); }
  if (f.cat) { params.push(Number(f.cat)); where.push(`p.category_id = $${params.length}`); }
  if (f.floor) { params.push(f.floor); where.push(`p.floor = $${params.length}`); }
  const [{ rows }, { rows: cats }, { rows: labels }] = await Promise.all([
    q(`SELECT p.id, p.name, p.style_no, p.floor, p.price, p.active, p.photo IS NOT NULL AS has_photo, c.name AS category, c.code,
         count(v.id)::int AS variants, COALESCE(sum(v.stock), 0)::int AS stock
       FROM products p LEFT JOIN unbranded_categories c ON c.id = p.category_id LEFT JOIN product_variants v ON v.product_id = p.id AND v.active
       WHERE ${where.join(' AND ')} GROUP BY p.id, c.name, c.code ORDER BY p.style_no DESC LIMIT 300`, params),
    q('SELECT id, name FROM unbranded_categories ORDER BY sort_order, name'),
    q('SELECT COALESCE(sum(qty), 0)::int AS n FROM label_queue WHERE printed_at IS NULL'),
  ]);
  return (
    <>
      <UnbrandedTabs />
      <div className="page-head">
        <div><h1>Unbranded styles</h1><p>The shop&rsquo;s own clothing. Each style has its sizes and colours, an in-store barcode on every one, and old stickers linked where they exist.</p></div>
        <div className="actions">
          {labels[0].n > 0 && <Link className="btn ghost" href="/pos/labels/queue">{labels[0].n} labels to print</Link>}
          <Link className="btn" href="/admin/unbranded/intake">Stock intake</Link>
        </div>
      </div>
      <Flash ok={sp.ok} err={sp.err} />
      <form className="filters" method="get">
        <input type="search" name="q" defaultValue={f.q} placeholder="Style, SKU or barcode" aria-label="Search styles" />
        <select name="cat" defaultValue={f.cat} aria-label="Category"><option value="">All categories</option>{cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
        <select name="floor" defaultValue={f.floor} aria-label="Floor"><option value="">Both floors</option>{Object.entries(FLOORS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <button className="btn" type="submit">Filter</button>
      </form>
      <div className="table-scroll">
        <table className="t">
          <thead><tr><th>Style</th><th>Category</th><th>Floor</th><th className="right">Price</th><th className="right">Sizes/colours</th><th className="right">In stock</th><th /></tr></thead>
          <tbody>
            {rows.length === 0 && <tr><td colSpan={7} className="muted">No unbranded styles yet. <Link href="/admin/unbranded/intake">Start a stock intake.</Link></td></tr>}
            {rows.map((p) => (
              <tr key={p.id} className={p.active ? '' : 'muted'}>
                <td><Link href={`/admin/products/${p.id}`}>{p.name}</Link><div className="small muted">Style {String(p.style_no).padStart(4, '0')}{p.has_photo ? ' · photo' : ''}</div></td>
                <td>{p.category || <span className="muted">—</span>}{p.code && <span className="small muted"> {p.code}</span>}</td>
                <td className="small">{FLOORS[p.floor] || <span className="muted">—</span>}</td>
                <td className="right num">{rs(p.price)}</td>
                <td className="right num">{p.variants}</td>
                <td className="right num">{p.stock <= 0 ? <span className="refund">{p.stock}</span> : p.stock}</td>
                <td className="right"><Link className="btn ghost small" href={`/admin/unbranded/intake?style=${p.id}`}>Add stock</Link></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
