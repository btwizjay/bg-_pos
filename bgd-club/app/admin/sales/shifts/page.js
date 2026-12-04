import Link from 'next/link';
import { q } from '@/lib/db';
import { requireUser } from '@/lib/auth';
import { dateTime, rs } from '@/lib/format';
import Pager from '../../Pager';
import SalesTabs from '../SalesTabs';

export const metadata = { title: 'Shifts | Branded Gallery Dept. Console' };
const PAGE = 40;

// Owner: every cashier's shift with the cash that should have been in the drawer and what was counted.
export default async function Shifts({ searchParams }) {
  await requireUser('OWNER');
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page) || 1);
  const [{ rows }, { rows: count }] = await Promise.all([
    q(`SELECT sh.*, u.name AS user_name,
         (SELECT count(*) FROM sales s WHERE s.shift_id = sh.id AND s.kind = 'SALE' AND s.status = 'DONE')::int AS bills,
         (SELECT COALESCE(sum(CASE WHEN s.kind = 'SALE' THEN s.total ELSE -s.total END), 0) FROM sales s WHERE s.shift_id = sh.id AND s.status = 'DONE')::bigint AS net
       FROM shifts sh LEFT JOIN users u ON u.id = sh.user_id ORDER BY sh.opened_at DESC LIMIT ${PAGE} OFFSET ${(page - 1) * PAGE}`),
    q('SELECT count(*)::int AS n FROM shifts'),
  ]);
  const pages = Math.max(1, Math.ceil(count[0].n / PAGE));
  return (
    <>
      <SalesTabs />
      <div className="page-head"><div><h1>Shifts</h1><p>Each cashier&rsquo;s shift on the till and their cash count at the end.</p></div></div>
      <div className="table-scroll">
        <table className="t">
          <thead><tr><th>Shift</th><th>Cashier</th><th>Opened</th><th>Closed</th><th className="right">Bills</th><th className="right">Net sales</th><th className="right">Drawer</th><th /></tr></thead>
          <tbody>
            {rows.length === 0 && <tr><td colSpan={8} className="muted">No shifts yet. Cashiers open one on the till.</td></tr>}
            {rows.map((s) => {
              const diff = s.closed_at ? Number(s.counted_cash) - Number(s.expected_cash) : null;
              return (
                <tr key={s.id}>
                  <td className="num">{s.id}</td>
                  <td>{s.user_name || <span className="muted">Removed account</span>}</td>
                  <td className="small">{dateTime(s.opened_at)}</td>
                  <td className="small">{s.closed_at ? dateTime(s.closed_at) : <span className="pill dark">Open</span>}</td>
                  <td className="right num">{s.bills}</td>
                  <td className="right num">{rs(s.net)}</td>
                  <td className="right num">
                    {diff === null ? <span className="muted">—</span> : diff === 0 ? 'Balanced' : diff > 0 ? `${rs(diff)} over` : <span className="refund">{rs(-diff)} short</span>}
                    {s.note && <div className="small muted">{s.note}</div>}
                  </td>
                  <td className="right"><Link className="btn ghost small" href={`/pos/shift/${s.id}`} target="_blank">Report</Link></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <Pager page={page} pages={pages} href={(p) => `/admin/sales/shifts${p > 1 ? `?page=${p}` : ''}`} />
    </>
  );
}
