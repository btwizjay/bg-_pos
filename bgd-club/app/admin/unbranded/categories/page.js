import { requireUser } from '@/lib/auth';
import { q } from '@/lib/db';
import { saveCategoryAction } from '../actions';
import Flash from '../../Flash';
import UnbrandedTabs from '../UnbrandedTabs';

export const metadata = { title: 'Unbranded categories | Branded Gallery Dept. Console' };

// Owner: the categories unbranded styles are filed under. The 3-letter code goes into every SKU (UB-SHT-...).
export default async function Categories({ searchParams }) {
  await requireUser('OWNER');
  const sp = await searchParams;
  const { rows } = await q(`SELECT c.*, count(p.id)::int AS styles FROM unbranded_categories c LEFT JOIN products p ON p.category_id = c.id
    GROUP BY c.id ORDER BY c.sort_order, c.name`);
  return (
    <>
      <UnbrandedTabs />
      <div className="page-head"><div><h1>Categories</h1><p>Every unbranded style belongs to one. The code is part of each SKU, so change it only before styles use it.</p></div></div>
      <Flash ok={sp.ok} err={sp.err} />
      <div className="table-scroll">
        <table className="t">
          <thead><tr><th>Category</th><th>Code</th><th className="right">Order</th><th className="right">Styles</th><th /></tr></thead>
          <tbody>
            {rows.map((c) => (
              <tr key={c.id} className={c.active ? '' : 'muted'}>
                <td colSpan={5}>
                  <form action={saveCategoryAction} className="actions">
                    <input type="hidden" name="id" value={c.id} />
                    <input name="name" defaultValue={c.name} aria-label="Name" required style={{ minWidth: 180 }} />
                    <input name="code" defaultValue={c.code} aria-label="Code" required maxLength={3} style={{ width: 70, textTransform: 'uppercase' }} readOnly={c.styles > 0} title={c.styles > 0 ? 'In use by styles' : ''} />
                    <input name="sort_order" defaultValue={c.sort_order} aria-label="Order" inputMode="numeric" style={{ width: 60 }} />
                    <span className="small muted">{c.styles} {c.styles === 1 ? 'style' : 'styles'}</span>
                    <label className="check small"><input type="checkbox" name="active" defaultChecked={c.active} /> In use</label>
                    <button className="btn ghost small" type="submit">Save</button>
                  </form>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <form action={saveCategoryAction} className="card form" style={{ marginTop: 22 }}>
        <h2 style={{ margin: 0 }}>Add a category</h2>
        <div className="form cols">
          <div className="field"><label htmlFor="name">Name</label><input id="name" name="name" required placeholder="Shorts" /></div>
          <div className="field"><label htmlFor="code">Code (3 letters)</label><input id="code" name="code" required maxLength={3} placeholder="SHR" style={{ textTransform: 'uppercase' }} /></div>
          <div className="field"><label htmlFor="sort_order">Order</label><input id="sort_order" name="sort_order" inputMode="numeric" placeholder="9" /></div>
        </div>
        <div className="actions"><button className="btn" type="submit">Add category</button></div>
      </form>
    </>
  );
}
