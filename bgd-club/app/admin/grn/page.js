import Link from 'next/link';
import { q } from '@/lib/db';
import { requireUser } from '@/lib/auth';
import { dateOnly, todayLK } from '@/lib/format';
import { grnNo, GRN_TOTALS_SQL, lkr } from '@/lib/grn';
import Flash from '../Flash';
import GrnTabs from './GrnTabs';

export const metadata = { title: 'Goods received | Branded Gallery Dept. Console' };

const STATUS = { DRAFT: 'Draft', POSTED: 'Posted', VOID: 'Void' };

// Owner: every delivery against its supplier invoice, with what is still to pay and what is short.
export default async function GrnList({ searchParams }) {
  await requireUser('OWNER');
  const sp = await searchParams;
  const f = {
    supplier: String(sp.supplier || '').replace(/\D/g, ''),
    show: ['draft', 'unpaid', 'short', 'all'].includes(sp.show) ? sp.show : 'all',
  };
  const where = [];
  const params = [];
  if (f.supplier) { params.push(Number(f.supplier)); where.push(`g.supplier_id = $${params.length}`); }
  if (f.show === 'draft') where.push("g.status = 'DRAFT'");
  if (f.show === 'unpaid') where.push("g.status = 'POSTED' AND g.paid_at IS NULL");
  if (f.show === 'short') where.push("g.claim_status = 'OPEN'");
  const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const [{ rows }, { rows: suppliers }, { rows: k }] = await Promise.all([
    q(`SELECT g.*, s.name AS supplier, t.* FROM grns g JOIN suppliers s ON s.id = g.supplier_id
       LEFT JOIN (${GRN_TOTALS_SQL} GROUP BY l.grn_id) t ON t.grn_id = g.id
       ${w} ORDER BY g.received_date DESC, g.id DESC LIMIT 200`, params),
    q('SELECT id, name FROM suppliers ORDER BY name'),
    q(`SELECT
         COALESCE(sum(COALESCE(g.invoice_total, t.invoiced_value) - CASE WHEN g.claim_status = 'SETTLED' THEN t.short_value ELSE 0 END) FILTER (WHERE g.status = 'POSTED' AND g.paid_at IS NULL), 0) AS to_pay,
         COALESCE(sum(COALESCE(g.invoice_total, t.invoiced_value) - CASE WHEN g.claim_status = 'SETTLED' THEN t.short_value ELSE 0 END) FILTER (WHERE g.status = 'POSTED' AND g.paid_at IS NULL AND g.due_date < CURRENT_DATE), 0) AS overdue,
         COALESCE(sum(t.short_value) FILTER (WHERE g.claim_status = 'OPEN'), 0) AS claims,
         count(*) FILTER (WHERE g.status = 'DRAFT')::int AS drafts
       FROM grns g LEFT JOIN (${GRN_TOTALS_SQL} GROUP BY l.grn_id) t ON t.grn_id = g.id`),
  ]);
  const K = k[0];
  const today = todayLK();

  return (
    <>
      <GrnTabs />
      <div className="page-head">
        <div><h1>Goods received</h1><p>Each delivery against its supplier invoice: what was invoiced, what arrived, what is short and what is still to pay.</p></div>
        <div className="actions"><Link className="btn" href="/admin/grn/new">New GRN</Link></div>
      </div>
      <Flash ok={sp.ok} err={sp.err} />
      <div className="kpis">
        <div className="kpi"><div className="l">Still to pay</div><div className="v num" style={{ fontSize: 20, paddingTop: 8 }}>{lkr(K.to_pay)}</div></div>
        <div className="kpi"><div className="l">Overdue</div><div className={`v num${Number(K.overdue) > 0 ? ' refund' : ''}`} style={{ fontSize: 20, paddingTop: 8 }}>{lkr(K.overdue)}</div></div>
        <div className="kpi"><div className="l">Open shortage claims</div><div className="v num" style={{ fontSize: 20, paddingTop: 8 }}>{lkr(K.claims)}</div></div>
        <div className="kpi"><div className="l">Drafts not posted</div><div className="v num">{K.drafts}</div></div>
      </div>
      <form className="filters" method="get">
        <select name="supplier" defaultValue={f.supplier} aria-label="Supplier">
          <option value="">Every supplier</option>
          {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
        <select name="show" defaultValue={f.show} aria-label="Show">
          <option value="all">All GRNs</option>
          <option value="unpaid">Posted, not paid</option>
          <option value="short">With an open shortage claim</option>
          <option value="draft">Drafts</option>
        </select>
        <button className="btn" type="submit">Show</button>
      </form>
      <div className="table-scroll">
        <table className="t">
          <thead><tr><th>GRN</th><th>Supplier / invoice</th><th>Received</th><th className="right">Items</th><th className="right">Invoiced</th><th className="right">Short</th><th>Due</th><th>Status</th></tr></thead>
          <tbody>
            {rows.length === 0 && <tr><td colSpan={8} className="muted">No GRNs yet. <Link href="/admin/grn/new">Enter the first delivery.</Link></td></tr>}
            {rows.map((g) => {
              const overdue = g.status === 'POSTED' && !g.paid_at && g.due_date && g.due_date < today;
              return (
                <tr key={g.id}>
                  <td className="num"><Link href={`/admin/grn/${g.id}`}>{grnNo(g.id)}</Link></td>
                  <td>{g.supplier}<div className="small muted">Invoice {g.invoice_no}{g.invoice_date ? `, ${dateOnly(g.invoice_date)}` : ''}</div></td>
                  <td className="small">{dateOnly(g.received_date)}</td>
                  <td className="right num">{g.received_qty ?? 0}{g.invoiced_qty !== g.received_qty && g.invoiced_qty ? <div className="small muted">of {g.invoiced_qty}</div> : null}</td>
                  <td className="right num">{lkr(g.invoice_total ?? g.invoiced_value)}</td>
                  <td className="right num">{Number(g.short_value) > 0 ? <span className="refund">{lkr(g.short_value)}</span> : <span className="muted">—</span>}{g.claim_status === 'SETTLED' && <div className="small muted">credited</div>}</td>
                  <td className="small">{g.paid_at ? <span className="muted">Paid {dateOnly(g.paid_at)}</span> : g.due_date ? <span className={overdue ? 'refund' : ''}>{dateOnly(g.due_date)}{overdue ? ', overdue' : ''}</span> : <span className="muted">—</span>}</td>
                  <td><span className={`pill${g.status === 'DRAFT' ? '' : g.status === 'VOID' ? ' red' : ' dark'}`}>{STATUS[g.status]}</span></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}
