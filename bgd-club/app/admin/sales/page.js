import { Fragment } from 'react';
import Link from 'next/link';
import { q } from '@/lib/db';
import { kindSplit, KIND_LABEL } from '@/lib/reports';
import { requireUser } from '@/lib/auth';
import { memberNo, dateTime, rs, pts } from '@/lib/format';
import { receiptNo, PAY_METHODS } from '@/lib/pos-calc';
import Flash from '../Flash';
import Pager from '../Pager';
import SalesTabs from './SalesTabs';
import { salesFilters } from './filters';

export const metadata = { title: 'Sales | Branded Gallery Dept. Console' };
const PAGE = 50;

// Owner: every bill and return from the till, with takings by payment method, the best sellers and the share
// of sales made to members, for any dates.
export default async function Sales({ searchParams }) {
  await requireUser('OWNER');
  const sp = await searchParams;
  const { f, today, where, params, qs } = salesFilters(sp);
  const page = Math.max(1, Number(sp.page) || 1);
  const done = `${where} AND s.status = 'DONE'`;

  const [{ rows: k }, { rows: pay }, { rows: top }, { rows: list }, { rows: count }, { rows: users }, { rows: machines }] = await Promise.all([
    q(`SELECT count(*) FILTER (WHERE s.kind = 'SALE')::int AS bills,
         COALESCE(sum(s.total) FILTER (WHERE s.kind = 'SALE'), 0)::bigint AS sales,
         COALESCE(sum(s.discount) FILTER (WHERE s.kind = 'SALE'), 0)::bigint AS discounts,
         COALESCE(sum(s.total) FILTER (WHERE s.kind = 'RETURN'), 0)::bigint AS returns,
         COALESCE(sum(s.total) FILTER (WHERE s.kind = 'SALE' AND s.member_id IS NOT NULL), 0)::bigint AS member_sales,
         COALESCE(sum(s.vat) FILTER (WHERE s.kind = 'SALE'), 0)::bigint - COALESCE(sum(s.vat) FILTER (WHERE s.kind = 'RETURN'), 0)::bigint AS vat,
         COALESCE(sum(i.units) FILTER (WHERE s.kind = 'SALE'), 0)::int AS units
       FROM sales s LEFT JOIN LATERAL (SELECT sum(qty) AS units FROM sale_items WHERE sale_id = s.id) i ON TRUE ${done}`, params),
    q(`SELECT p.method, COALESCE(sum(p.amount) FILTER (WHERE s.kind = 'SALE'), 0)::bigint AS sales, COALESCE(sum(p.amount) FILTER (WHERE s.kind = 'RETURN'), 0)::bigint AS refunds
       FROM sales s JOIN sale_payments p ON p.sale_id = s.id ${done} GROUP BY p.method`, params),
    q(`SELECT i.name, sum(i.qty)::int AS units, sum(i.total)::bigint AS revenue FROM sales s JOIN sale_items i ON i.sale_id = s.id
       ${done} AND s.kind = 'SALE' GROUP BY i.name ORDER BY units DESC, revenue DESC LIMIT 8`, params),
    q(`SELECT s.*, m.full_name, u.name AS cashier, (SELECT sum(qty) FROM sale_items WHERE sale_id = s.id)::int AS units,
         (SELECT string_agg(method, ',' ORDER BY method) FROM sale_payments WHERE sale_id = s.id) AS methods
       FROM sales s LEFT JOIN members m ON m.id = s.member_id LEFT JOIN users u ON u.id = s.created_by
       ${where} ORDER BY s.created_at DESC LIMIT ${PAGE} OFFSET ${(page - 1) * PAGE}`, params),
    q(`SELECT count(*)::int AS n FROM sales s ${where}`, params),
    q('SELECT id, name FROM users ORDER BY name'),
    q(`SELECT COALESCE(t.name, 'No machine chosen') AS name, COALESCE(sum(p.amount) FILTER (WHERE s.kind = 'SALE'), 0)::bigint AS sales,
         COALESCE(sum(p.amount) FILTER (WHERE s.kind = 'RETURN'), 0)::bigint AS refunds
       FROM sales s JOIN sale_payments p ON p.sale_id = s.id LEFT JOIN pay_terminals t ON t.id = p.terminal_id
       ${done} AND p.method = 'CARD' GROUP BY t.id, t.name, t.sort_order ORDER BY t.sort_order NULLS LAST, t.name NULLS LAST`, params),
  ]);
  const K = k[0];
  const split = await kindSplit(where, params);
  const net = Number(K.sales) - Number(K.returns);
  const pages = Math.max(1, Math.ceil(count[0].n / PAGE));
  const byMethod = (m) => pay.find((r) => r.method === m) || { sales: 0, refunds: 0 };
  const range = f.from === f.to ? (f.from === today ? 'Today' : f.from) : `${f.from} to ${f.to}`;

  return (
    <>
      <SalesTabs />
      <div className="page-head">
        <div><h1>Sales</h1><p>Bills and returns from the till. {range}.</p></div>
        <a className="btn ghost" href={`/admin/sales/export${qs()}`}>Download CSV</a>
      </div>
      <Flash ok={sp.ok} err={sp.err} />
      <form className="filters" method="get">
        <input type="date" name="from" defaultValue={f.from} aria-label="From" />
        <input type="date" name="to" defaultValue={f.to} aria-label="To" />
        <select name="by" defaultValue={f.by} aria-label="Cashier">
          <option value="">Every cashier</option>
          {users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
        </select>
        <select name="kind" defaultValue={f.kind} aria-label="Type">
          <option value="">Bills and returns</option>
          <option value="sale">Bills only</option>
          <option value="return">Returns only</option>
          <option value="member">Members only</option>
          <option value="walkin">Walk-in only</option>
          <option value="void">Voided</option>
        </select>
        <select name="items" defaultValue={f.items} aria-label="Items">
          <option value="">Branded and unbranded</option>
          <option value="branded">Bills with branded items</option>
          <option value="unbranded">Bills with unbranded items</option>
          <option value="quick">Bills with quick sales</option>
        </select>
        <select name="method" defaultValue={f.method} aria-label="Payment">
          <option value="">Any payment</option>
          {Object.entries(PAY_METHODS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
        <button className="btn" type="submit">Show</button>
        <Link className="btn ghost" href="/admin/sales">Today</Link>
      </form>

      <div className="kpis">
        <div className="kpi"><div className="l">Net sales</div><div className="v num" style={{ fontSize: 22, paddingTop: 6 }}>{rs(net)}</div></div>
        <div className="kpi"><div className="l">Bills</div><div className="v num">{K.bills}</div></div>
        <div className="kpi"><div className="l">Average bill</div><div className="v num" style={{ fontSize: 22, paddingTop: 6 }}>{rs(K.bills ? Math.round(Number(K.sales) / K.bills) : 0)}</div></div>
        <div className="kpi"><div className="l">Items sold</div><div className="v num">{K.units}</div></div>
        <div className="kpi"><div className="l">Discounts</div><div className="v num" style={{ fontSize: 22, paddingTop: 6 }}>{rs(K.discounts)}</div></div>
        <div className="kpi"><div className="l">Returns</div><div className="v num" style={{ fontSize: 22, paddingTop: 6 }}>{rs(K.returns)}</div></div>
        <div className="kpi"><div className="l">Sold to members</div><div className="v num">{Number(K.sales) ? Math.round((Number(K.member_sales) * 100) / Number(K.sales)) : 0}%</div></div>
        {Number(K.vat) > 0 && <div className="kpi"><div className="l">VAT included</div><div className="v num" style={{ fontSize: 22, paddingTop: 6 }}>{rs(K.vat)}</div></div>}
      </div>

      <div className="card">
        <h2>Branded / Unbranded</h2>
        <table className="t">
          <thead><tr><th>Items</th><th className="right">Units out</th><th className="right">Units back</th><th className="right">Sold</th><th className="right">Refunded</th><th className="right">Net</th></tr></thead>
          <tbody>
            {split.map((r) => (
              <tr key={r.kind}><td>{KIND_LABEL[r.kind]}</td><td className="right num">{r.unitsOut}</td><td className="right num">{r.unitsBack}</td><td className="right num">{rs(r.sold)}</td><td className="right num">{rs(r.refunded)}</td><td className="right num"><b>{rs(r.net)}</b></td></tr>
            ))}
          </tbody>
        </table>
        <p className="small muted" style={{ marginBottom: 0 }}>By bill line, before any discount on the whole bill. Quick sales are unbranded items sold without a tag, approved by a manager.</p>
      </div>

      <div className="grid2">
        <div className="card">
          <h2>By payment</h2>
          <table className="t">
            <thead><tr><th>Payment</th><th className="right">Taken</th><th className="right">Refunded</th><th className="right">Net</th></tr></thead>
            <tbody>
              {Object.entries(PAY_METHODS).map(([m, label]) => {
                const r = byMethod(m);
                const f2 = (v) => (m === 'POINTS' ? `${pts(v)} pts` : rs(v));
                return (
                  <Fragment key={m}>
                    <tr><td>{label}</td><td className="right num">{f2(r.sales)}</td><td className="right num">{f2(r.refunds)}</td><td className="right num"><b>{f2(Number(r.sales) - Number(r.refunds))}</b></td></tr>
                    {m === 'CARD' && machines.length > 0 && machines.map((t) => (
                      <tr key={`t-${t.name}`} className="sub-row"><td className="small">&nbsp;&nbsp;{t.name}</td><td className="right num small">{rs(t.sales)}</td><td className="right num small">{rs(t.refunds)}</td><td className="right num small">{rs(Number(t.sales) - Number(t.refunds))}</td></tr>
                    ))}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="card">
          <h2>Best sellers</h2>
          {top.length === 0 ? <p className="small muted">Nothing sold in these dates.</p> : (
            <table className="t">
              <thead><tr><th>Item</th><th className="right">Units</th><th className="right">Sales</th></tr></thead>
              <tbody>{top.map((t) => <tr key={t.name}><td>{t.name}</td><td className="right num">{t.units}</td><td className="right num">{rs(t.revenue)}</td></tr>)}</tbody>
            </table>
          )}
        </div>
      </div>

      <div className="table-scroll">
        <table className="t">
          <thead><tr><th>Receipt</th><th>When</th><th>Customer</th><th className="right">Items</th><th className="right">Amount</th><th className="hide-sm">Paid by</th><th className="hide-sm">Cashier</th></tr></thead>
          <tbody>
            {list.length === 0 && <tr><td colSpan={7} className="muted">No bills for these filters.</td></tr>}
            {list.map((s) => (
              <tr key={s.id}>
                <td className="num"><Link href={`/admin/sales/${s.id}`}>{receiptNo(s)}</Link>{s.status === 'VOID' && <div><span className="pill red">Void</span></div>}</td>
                <td className="small">{dateTime(s.created_at)}</td>
                <td>{s.member_id ? <><Link href={`/admin/members/${s.member_id}`}>{s.full_name}</Link><div className="small muted">{memberNo(s.member_id)}</div></> : <span className="muted">Walk-in</span>}</td>
                <td className="right num">{s.units}</td>
                <td className="right num">{s.kind === 'RETURN' ? <span className="refund">−{rs(s.total)}</span> : rs(s.total)}{Number(s.discount) > 0 && s.kind === 'SALE' && <div className="small muted">{rs(s.discount)} off</div>}</td>
                <td className="hide-sm small">{(s.methods || '').split(',').filter(Boolean).map((m) => PAY_METHODS[m]).join(', ')}</td>
                <td className="hide-sm small">{s.cashier || <span className="muted">Removed account</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Pager page={page} pages={pages} href={(p) => `/admin/sales${qs({ page: p > 1 ? String(p) : '' })}`} />
    </>
  );
}
