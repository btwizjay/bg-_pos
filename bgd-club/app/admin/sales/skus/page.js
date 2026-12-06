import Link from 'next/link';
import { q } from '@/lib/db';
import { requireUser } from '@/lib/auth';
import { rs, dateTime } from '@/lib/format';
import { receiptNo } from '@/lib/pos-calc';
import SalesTabs from '../SalesTabs';
import PrintButton from './PrintButton';
import { skuReportFilters, skuGroups, skuItems } from './report';

export const metadata = { title: 'SKU report | Branded Gallery Dept. Console' };

// End of day: what left the shop by SKU, to tick off against the hard-copy stock ledgers. Grouped by SKU, or
// every entry as it was scanned, with its receipt, time and price. Same SKU any number of times is expected.
export default async function SkuReport({ searchParams }) {
  const user = await requireUser('MANAGER');
  const sp = await searchParams;
  const r = skuReportFilters(sp, user);
  const [groups, items, { rows: users }] = await Promise.all([
    r.view === 'sku' ? skuGroups(r) : Promise.resolve([]),
    r.view === 'items' ? skuItems(r) : Promise.resolve([]),
    r.owner ? q('SELECT id, name FROM users ORDER BY name') : Promise.resolve({ rows: [] }),
  ]);
  const sum = (list, k) => list.reduce((a, x) => a + Number(x[k] || 0), 0);
  const range = r.f.from === r.f.to ? (r.f.from === r.today ? `Today, ${r.f.from}` : r.f.from) : `${r.f.from} to ${r.f.to}`;
  const out = r.view === 'sku' ? sum(groups, 'units_out') : items.filter((i) => i.kind === 'SALE').reduce((a, i) => a + i.qty, 0);
  const back = r.view === 'sku' ? sum(groups, 'units_back') : items.filter((i) => i.kind === 'RETURN').reduce((a, i) => a + i.qty, 0);
  const sold = r.view === 'sku' ? sum(groups, 'sold') : items.filter((i) => i.kind === 'SALE').reduce((a, i) => a + Number(i.total), 0);
  const refunded = r.view === 'sku' ? sum(groups, 'refunded') : items.filter((i) => i.kind === 'RETURN').reduce((a, i) => a + Number(i.total), 0);

  return (
    <>
      {r.owner && <SalesTabs />}
      <div className="page-head">
        <div>
          <h1>SKU report</h1>
          <p>Every item that left the shop through the till, by SKU, to check against the stock ledgers. {range}. Voided bills are left out.</p>
        </div>
        <div className="actions no-print">
          <PrintButton />
          <a className="btn ghost" href={`/admin/sales/skus/export${r.qs()}`}>Download CSV</a>
        </div>
      </div>
      <form className="filters no-print" method="get">
        <div className="segmented" role="radiogroup" aria-label="Layout">
          <label><input type="radio" name="view" value="sku" defaultChecked={r.view === 'sku'} /> <span>By SKU</span></label>
          <label><input type="radio" name="view" value="items" defaultChecked={r.view === 'items'} /> <span>Every entry</span></label>
        </div>
        {r.owner && (
          <>
            <input type="date" name="from" defaultValue={r.f.from} aria-label="From" />
            <input type="date" name="to" defaultValue={r.f.to} aria-label="To" />
            <select name="by" defaultValue={r.f.by} aria-label="Cashier">
              <option value="">Every cashier</option>
              {users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
            </select>
          </>
        )}
        <select name="items" defaultValue={r.f.items} aria-label="Items">
          <option value="">Branded and unbranded</option>
          <option value="branded">Branded only</option>
          <option value="unbranded">Unbranded only</option>
        </select>
        <button className="btn" type="submit">Show</button>
        {!r.owner && <span className="small muted">Staff see today. The owner can choose other days.</span>}
      </form>

      <div className="kpis">
        <div className="kpi"><div className="l">Items out</div><div className="v num">{out}</div></div>
        <div className="kpi"><div className="l">Items back</div><div className="v num">{back}</div></div>
        <div className="kpi"><div className="l">Net items out</div><div className="v num">{out - back}</div></div>
        <div className="kpi"><div className="l">Sales less returns</div><div className="v num" style={{ fontSize: 22, paddingTop: 6 }}>{rs(sold - refunded)}</div></div>
      </div>

      {r.view === 'sku' ? (
        <div className="table-scroll">
          <table className="t sku-report">
            <thead><tr><th>SKU</th><th>Item</th><th className="right">Out</th><th className="right">Back</th><th className="right">Net</th><th className="right">Bills</th><th className="right">Sold</th><th className="right">Refunded</th><th className="hide-sm">First / last</th><th className="no-print">Checked</th></tr></thead>
            <tbody>
              {groups.length === 0 && <tr><td colSpan={10} className="muted">Nothing went through the till {r.f.from === r.f.to ? 'on this day' : 'in these days'}.</td></tr>}
              {groups.map((g) => (
                <tr key={g.sku}>
                  <td className="num"><b>{g.sku}</b>{g.open && <div className="small muted">Not in catalogue</div>}</td>
                  <td>{g.name === g.sku ? <span className="muted">—</span> : g.name}</td>
                  <td className="right num">{g.units_out}{g.entries > 1 && <div className="small muted">{g.entries} entries</div>}</td>
                  <td className="right num">{g.units_back || ''}</td>
                  <td className="right num"><b>{g.units_out - g.units_back}</b></td>
                  <td className="right num">{g.bills}</td>
                  <td className="right num">{rs(g.sold)}</td>
                  <td className="right num">{Number(g.refunded) ? rs(g.refunded) : ''}</td>
                  <td className="hide-sm small">{dateTime(g.first_at).split(', ')[1]}{g.last_at > g.first_at ? ` – ${dateTime(g.last_at).split(', ')[1]}` : ''}</td>
                  <td className="no-print"><input type="checkbox" aria-label={`Checked ${g.sku}`} /></td>
                </tr>
              ))}
            </tbody>
            {groups.length > 0 && (
              <tfoot><tr><td colSpan={2}><b>{groups.length} SKUs</b></td><td className="right num"><b>{out}</b></td><td className="right num"><b>{back}</b></td><td className="right num"><b>{out - back}</b></td><td /><td className="right num"><b>{rs(sold)}</b></td><td className="right num"><b>{rs(refunded)}</b></td><td colSpan={2} /></tr></tfoot>
            )}
          </table>
        </div>
      ) : (
        <div className="table-scroll">
          <table className="t sku-report">
            <thead><tr><th>Time</th><th>Receipt</th><th>SKU</th><th>Item</th><th className="right">Qty</th><th className="right">Price</th><th className="right">Discount</th><th className="right">Line total</th><th className="hide-sm">Cashier</th></tr></thead>
            <tbody>
              {items.length === 0 && <tr><td colSpan={9} className="muted">Nothing went through the till {r.f.from === r.f.to ? 'on this day' : 'in these days'}.</td></tr>}
              {items.map((i) => (
                <tr key={i.id}>
                  <td className="small num">{dateTime(i.created_at)}</td>
                  <td className="num">{r.owner ? <Link href={`/admin/sales/${i.sale_id}`}>{receiptNo({ id: i.sale_id, kind: i.kind })}</Link> : receiptNo({ id: i.sale_id, kind: i.kind })}</td>
                  <td className="num"><b>{i.sku}</b></td>
                  <td>{i.name === i.sku ? <span className="muted">—</span> : i.name}</td>
                  <td className="right num">{i.kind === 'RETURN' ? <span className="refund">−{i.qty}</span> : i.qty}</td>
                  <td className="right num">{rs(i.unit_price)}</td>
                  <td className="right num">{Number(i.discount) ? rs(i.discount) : ''}</td>
                  <td className="right num">{i.kind === 'RETURN' ? <span className="refund">−{rs(i.total)}</span> : rs(i.total)}</td>
                  <td className="hide-sm small">{i.cashier || ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
