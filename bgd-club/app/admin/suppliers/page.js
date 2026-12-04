import Link from 'next/link';
import { q } from '@/lib/db';
import { requireUser } from '@/lib/auth';
import { GRN_TOTALS_SQL, lkr } from '@/lib/grn';
import { saveSupplier } from '../grn/actions';
import Flash from '../Flash';
import GrnTabs from '../grn/GrnTabs';

export const metadata = { title: 'Suppliers | Branded Gallery Dept. Console' };

// Owner: the suppliers goods come from, with what is still to pay each and open shortage claims.
export default async function Suppliers({ searchParams }) {
  await requireUser('OWNER');
  const sp = await searchParams;
  const { rows } = await q(
    `SELECT s.*,
       count(g.id) FILTER (WHERE g.status = 'POSTED')::int AS grns,
       COALESCE(sum(COALESCE(g.invoice_total, t.invoiced_value) - CASE WHEN g.claim_status = 'SETTLED' THEN t.short_value ELSE 0 END) FILTER (WHERE g.status = 'POSTED' AND g.paid_at IS NULL), 0) AS to_pay,
       COALESCE(sum(t.short_value) FILTER (WHERE g.claim_status = 'OPEN'), 0) AS claims
     FROM suppliers s LEFT JOIN grns g ON g.supplier_id = s.id LEFT JOIN (${GRN_TOTALS_SQL} GROUP BY l.grn_id) t ON t.grn_id = g.id
     GROUP BY s.id ORDER BY s.active DESC, s.name`
  );
  return (
    <>
      <GrnTabs />
      <div className="page-head"><div><h1>Suppliers</h1><p>Who the shop buys from. Credit days set each new GRN&rsquo;s payment due date.</p></div></div>
      <Flash ok={sp.ok} err={sp.err} />
      <div className="table-scroll">
        <table className="t">
          <thead><tr><th>Supplier</th><th className="right">Credit days</th><th className="right">GRNs</th><th className="right">Still to pay</th><th className="right">Open claims</th><th /></tr></thead>
          <tbody>
            {rows.length === 0 && <tr><td colSpan={6} className="muted">No suppliers yet. Add one below.</td></tr>}
            {rows.map((s) => (
              <tr key={s.id} className={s.active ? '' : 'muted'}>
                <td><b>{s.name}</b>{!s.active && <span className="pill" style={{ marginLeft: 8 }}>Not in use</span>}<div className="small muted">{[s.phone, s.email].filter(Boolean).join(' · ')}</div></td>
                <td className="right num">{s.credit_days || '—'}</td>
                <td className="right num"><Link href={`/admin/grn?supplier=${s.id}`}>{s.grns}</Link></td>
                <td className="right num">{lkr(s.to_pay)}</td>
                <td className="right num">{Number(s.claims) > 0 ? <span className="refund">{lkr(s.claims)}</span> : '—'}</td>
                <td className="right">
                  <details className="sup-edit">
                    <summary className="btn ghost small">Edit</summary>
                    <form action={saveSupplier} className="form">
                      <input type="hidden" name="id" value={s.id} />
                      <div className="field"><label>Name</label><input name="name" defaultValue={s.name} required /></div>
                      <div className="field"><label>Phone</label><input name="phone" defaultValue={s.phone} /></div>
                      <div className="field"><label>Email</label><input name="email" defaultValue={s.email} /></div>
                      <div className="field"><label>Address</label><input name="address" defaultValue={s.address} /></div>
                      <div className="field"><label>Credit days</label><input name="credit_days" inputMode="numeric" defaultValue={s.credit_days} /></div>
                      <div className="field"><label>Notes</label><input name="notes" defaultValue={s.notes} /></div>
                      <label className="check"><input type="checkbox" name="active" defaultChecked={s.active} /> In use</label>
                      <button className="btn small" type="submit">Save</button>
                    </form>
                  </details>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <form action={saveSupplier} className="card form" style={{ marginTop: 22 }}>
        <h2 style={{ margin: 0 }}>Add a supplier</h2>
        <div className="form cols">
          <div className="field"><label htmlFor="name">Name</label><input id="name" name="name" required placeholder="D Samson & Sons (Pvt) Ltd" /></div>
          <div className="field"><label htmlFor="credit_days">Credit days</label><input id="credit_days" name="credit_days" inputMode="numeric" placeholder="0" /></div>
          <div className="field"><label htmlFor="phone">Phone</label><input id="phone" name="phone" /></div>
          <div className="field"><label htmlFor="email">Email</label><input id="email" name="email" /></div>
        </div>
        <div className="field"><label htmlFor="address">Address</label><input id="address" name="address" /></div>
        <div className="field"><label htmlFor="notes">Notes</label><input id="notes" name="notes" placeholder="Rep, account number" /></div>
        <div className="actions"><button className="btn" type="submit">Add supplier</button></div>
      </form>
    </>
  );
}
