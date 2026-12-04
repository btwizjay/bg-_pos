import Link from 'next/link';
import { redirect } from 'next/navigation';
import { q } from '@/lib/db';
import { getUser } from '@/lib/auth';
import { rs, dateTime, memberNo } from '@/lib/format';
import { receiptNo } from '@/lib/pos-calc';
import { openShiftFor, shiftSummary } from '@/lib/pos';
import { recordCashMove, endShift } from '../actions';
import PosShell from '../PosShell';
import ShiftReport from '../ShiftReport';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Shift | Branded Gallery Dept.', robots: { index: false, follow: false } };

// The cashier's shift: what the drawer should hold, cash paid in or out, this shift's bills (to reprint), and
// closing the shift with the cash counted.
export default async function ShiftPage({ searchParams }) {
  const user = await getUser();
  if (!user) redirect('/admin/login?next=/pos');
  const sp = await searchParams;
  const shift = await openShiftFor(user.id);
  if (!shift) redirect('/pos');
  const [sum, { rows: bills }, { rows: moves }] = await Promise.all([
    shiftSummary(shift.id),
    q(`SELECT s.id, s.kind, s.total, s.status, s.member_id, s.created_at, m.full_name FROM sales s LEFT JOIN members m ON m.id = s.member_id
       WHERE s.shift_id = $1 ORDER BY s.created_at DESC LIMIT 100`, [shift.id]),
    q('SELECT * FROM cash_moves WHERE shift_id = $1 ORDER BY created_at DESC', [shift.id]),
  ]);

  return (
    <PosShell title="Shift" userName={user.name}>
      {sp.err && <div className="flash err" role="alert">{sp.err}</div>}
      {sp.ok && <div className="flash" role="status">{sp.ok}</div>}
      <div className="grid2">
        <div className="card">
          <h2>This shift</h2>
          <ShiftReport sum={sum} />
        </div>
        <div>
          <div className="card">
            <h2>Cash paid in or out</h2>
            <p className="small muted" style={{ marginTop: -6 }}>Anything taken from or added to the drawer that is not a bill: change from the bank, a courier paid in cash.</p>
            <form action={recordCashMove} className="form">
              <div className="segmented" role="radiogroup" aria-label="Direction">
                <label><input type="radio" name="direction" value="out" defaultChecked /> <span>Paid out</span></label>
                <label><input type="radio" name="direction" value="in" /> <span>Paid in</span></label>
              </div>
              <div className="form cols">
                <div className="field"><label htmlFor="amount">Amount (Rs)</label><input id="amount" name="amount" inputMode="numeric" required /></div>
                <div className="field"><label htmlFor="reason">Reason</label><input id="reason" name="reason" required placeholder="Courier, change from bank" /></div>
              </div>
              <div className="actions"><button className="btn" type="submit">Record</button></div>
            </form>
            {moves.length > 0 && (
              <table className="t" style={{ marginTop: 14 }}>
                <tbody>
                  {moves.map((mv) => (
                    <tr key={mv.id}><td className="small">{dateTime(mv.created_at)}</td><td>{mv.reason}</td><td className="right num">{mv.amount < 0 ? <span className="refund">−{rs(-mv.amount)}</span> : rs(mv.amount)}</td></tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
          <div className="card">
            <h2>Close the shift</h2>
            <p className="small muted" style={{ marginTop: -6 }}>Count every note and coin in the drawer, including the float, and enter the total. The console compares it with what should be there.</p>
            <form action={endShift} className="form">
              <div className="field"><label htmlFor="counted">Cash counted (Rs)</label><input id="counted" name="counted" inputMode="numeric" required /></div>
              <div className="field"><label htmlFor="note">Note</label><input id="note" name="note" placeholder="Optional, for example why it is short" /></div>
              <div className="actions"><button className="btn" type="submit">Close shift and print the report</button></div>
            </form>
          </div>
        </div>
      </div>

      <div className="card">
        <h2>Bills this shift</h2>
        <p className="small muted" style={{ marginTop: -6 }}>Checking against the stock ledgers? <Link href="/admin/sales/skus">Today&rsquo;s SKU report</Link> lists every item out, by SKU, to print or download.</p>
        {bills.length === 0 ? <p className="small muted">No bills yet.</p> : (
          <div className="table-scroll">
            <table className="t">
              <thead><tr><th>Receipt</th><th>When</th><th>Member</th><th className="right">Amount</th><th /></tr></thead>
              <tbody>
                {bills.map((b) => (
                  <tr key={b.id}>
                    <td className="num">{receiptNo(b)}{b.status === 'VOID' && <span className="pill red" style={{ marginLeft: 8 }}>Void</span>}</td>
                    <td className="small">{dateTime(b.created_at)}</td>
                    <td>{b.member_id ? <>{b.full_name}<div className="small muted">{memberNo(b.member_id)}</div></> : <span className="muted">Walk-in</span>}</td>
                    <td className="right num">{b.kind === 'RETURN' ? <span className="refund">−{rs(b.total)}</span> : rs(b.total)}</td>
                    <td className="right">
                      <a className="btn ghost small" href={`/pos/receipt/${b.id}`} target="bgd-receipt">Reprint</a>
                      {b.kind === 'SALE' && b.status === 'DONE' && <Link className="btn ghost small" style={{ marginLeft: 6 }} href={`/pos/returns?no=${receiptNo(b)}`}>Return</Link>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </PosShell>
  );
}
