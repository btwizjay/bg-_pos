import Link from 'next/link';
import { requireUser } from '@/lib/auth';
import { rs } from '@/lib/format';
import { unbrandedStock } from '@/lib/reports';
import { FLOORS, listCategories } from '@/lib/unbranded';
import UnbrandedTabs from '../UnbrandedTabs';

export const metadata = { title: 'Unbranded stock | Branded Gallery Dept. Console' };
export const dynamic = 'force-dynamic';

// Managers: unbranded stock by category, style, size and colour, with what has sold and what the stock is worth.
export default async function UnbrandedStock({ searchParams }) {
  await requireUser('MANAGER');
  const sp = await searchParams;
  const f = { cat: String(sp.cat || '').replace(/\D/g, ''), floor: ['LADIES', 'MENS'].includes(sp.floor) ? sp.floor : '' };
  const [rows, cats] = await Promise.all([unbrandedStock({ categoryId: f.cat || null, floor: f.floor || null }), listCategories({ all: true })]);
  const sum = (list, k) => list.reduce((a, r) => a + Number(r[k] || 0), 0);
  const groups = [];
  for (const r of rows) {
    let g = groups[groups.length - 1];
    if (!g || g.category !== (r.category || 'No category')) groups.push((g = { category: r.category || 'No category', styles: [] }));
    let st = g.styles[g.styles.length - 1];
    if (!st || st.productId !== r.product_id) g.styles.push((st = { productId: r.product_id, name: r.style, styleNo: r.style_no, floor: r.floor, rows: [] }));
    st.rows.push(r);
  }
  const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v)).toString();
  return (
    <>
      <UnbrandedTabs />
      <div className="page-head">
        <div><h1>Unbranded stock</h1><p>On hand, sold (net of returns) and stock value at cost and at selling price.</p></div>
        <div className="actions no-print"><a className="btn ghost" href={`/admin/unbranded/stock/export${qs ? `?${qs}` : ''}`}>Download CSV</a></div>
      </div>
      <form className="filters no-print" method="get">
        <select name="cat" defaultValue={f.cat} aria-label="Category"><option value="">All categories</option>{cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
        <select name="floor" defaultValue={f.floor} aria-label="Floor"><option value="">Both floors</option>{Object.entries(FLOORS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <button className="btn" type="submit">Show</button>
      </form>
      <div className="kpis">
        <div className="kpi"><div className="l">Styles</div><div className="v num">{new Set(rows.map((r) => r.product_id)).size}</div></div>
        <div className="kpi"><div className="l">Pieces on hand</div><div className="v num">{sum(rows, 'stock')}</div></div>
        <div className="kpi"><div className="l">Sold</div><div className="v num">{sum(rows, 'sold')}</div></div>
        <div className="kpi"><div className="l">Value at cost</div><div className="v num" style={{ fontSize: 20, paddingTop: 8 }}>{rs(sum(rows, 'atCost'))}</div></div>
        <div className="kpi"><div className="l">Value at retail</div><div className="v num" style={{ fontSize: 20, paddingTop: 8 }}>{rs(sum(rows, 'atRetail'))}</div></div>
      </div>
      {groups.length === 0 && <p className="muted">No unbranded stock yet.</p>}
      {groups.map((g) => {
        const all = g.styles.flatMap((s) => s.rows);
        return (
          <div key={g.category} className="card">
            <h2>{g.category} <small className="muted">{sum(all, 'stock')} pcs · {rs(sum(all, 'atRetail'))} at retail</small></h2>
            <div className="table-scroll">
              <table className="t">
                <thead><tr><th>Style / size · colour</th><th>SKU</th><th className="right">On hand</th><th className="right">Sold</th><th className="right">Price</th><th className="right">At cost</th><th className="right">At retail</th></tr></thead>
                <tbody>
                  {g.styles.map((st) => [
                    <tr key={`s${st.productId}`} className="ub-style-row">
                      <td colSpan={2}><Link href={`/admin/products/${st.productId}`}><b>{st.name}</b></Link> <span className="small muted">style {String(st.styleNo).padStart(4, '0')}{st.floor ? ` · ${FLOORS[st.floor]}` : ''}</span></td>
                      <td className="right num"><b>{sum(st.rows, 'stock')}</b></td><td className="right num">{sum(st.rows, 'sold')}</td><td />
                      <td className="right num">{rs(sum(st.rows, 'atCost'))}</td><td className="right num">{rs(sum(st.rows, 'atRetail'))}</td>
                    </tr>,
                    ...st.rows.map((r) => (
                      <tr key={r.id} className="sub-row">
                        <td>&nbsp;&nbsp;{[r.size, r.colour].filter(Boolean).join(' · ') || 'One size'}</td><td className="num small">{r.sku}</td>
                        <td className="right num">{r.stock <= 0 ? <span className="refund">{r.stock}</span> : r.stock}</td><td className="right num">{r.sold}</td>
                        <td className="right num">{rs(r.price)}</td><td className="right num">{rs(r.atCost)}</td><td className="right num">{rs(r.atRetail)}</td>
                      </tr>
                    )),
                  ])}
                </tbody>
              </table>
            </div>
          </div>
        );
      })}
    </>
  );
}
