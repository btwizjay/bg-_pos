import Link from 'next/link';
import { q } from '@/lib/db';
import { requireUser } from '@/lib/auth';
import { dateTime } from '@/lib/format';
import { AUDIT_LABELS, AREA_LABELS, auditFilters } from '@/lib/audit';
import Pager from '../Pager';
import SettingsTabs from '../SettingsTabs';
import PrintButton from '../sales/skus/PrintButton';

const PAGE = 50;

// Owner: the audit trail. Every sale, return, void, quick sale, stock change, price change, barcode link and
// manager approval, with who and when. Download as CSV, or print (Save as PDF in the print window).
export default async function Activity({ searchParams }) {
  await requireUser('OWNER');
  const sp = await searchParams;
  const { f, where, params, qs, active } = auditFilters(sp);
  const page = Math.max(1, Number(sp.page) || 1);

  const [{ rows: count }, { rows }, { rows: users }] = await Promise.all([
    q(`SELECT count(*)::int AS n FROM activity_log a ${where}`, params),
    q(`SELECT a.*, u.name FROM activity_log a LEFT JOIN users u ON u.id = a.user_id ${where}
       ORDER BY a.created_at DESC, a.id DESC LIMIT ${PAGE} OFFSET ${(page - 1) * PAGE}`, params),
    q('SELECT id, name FROM users ORDER BY name'),
  ]);
  const total = count[0].n;
  const pages = Math.max(1, Math.ceil(total / PAGE));
  const href = (p) => `/admin/activity${qs(p > 1 ? { page: String(p) } : {})}`;

  return (
    <>
      <SettingsTabs />
      <div className="page-head">
        <div><h1>Activity</h1><p>{total} {total === 1 ? 'action' : 'actions'}{active ? ' matching your filters' : ' in the console'}.</p></div>
        <div className="actions no-print">
          <a className="btn ghost" href={`/admin/activity/export${qs()}`}>Download CSV</a>
          <PrintButton />
        </div>
      </div>
      <form className="filters no-print" method="get">
        <input type="search" name="q" defaultValue={f.q} placeholder="Search details, e.g. INV-000012" />
        <select name="area" defaultValue={f.area} aria-label="Area">
          <option value="">Every area</option>
          {Object.entries(AREA_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <select name="what" defaultValue={f.what} aria-label="What">
          <option value="">Every action</option>
          {Object.entries(AUDIT_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <select name="who" defaultValue={f.who} aria-label="Who">
          <option value="">Everyone</option>
          {users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
          <option value="none">No team member (customer or system)</option>
        </select>
        <input type="date" name="from" defaultValue={f.from} aria-label="From" />
        <input type="date" name="to" defaultValue={f.to} aria-label="To" />
        <button className="btn" type="submit">Filter</button>
        {active && <Link className="btn ghost" href="/admin/activity">Clear</Link>}
      </form>
      <p className="print-only small">Branded Gallery Dept. audit trail{f.from || f.to ? `, ${f.from || '…'} to ${f.to || '…'}` : ''}. Printed {dateTime(new Date())}. {total} actions{total > PAGE ? `, page ${page} of ${pages}` : ''}.</p>
      <table className="t">
        <thead><tr><th>When</th><th>Who</th><th>What</th><th>Detail</th></tr></thead>
        <tbody>
          {rows.length === 0 && <tr><td colSpan={4} className="muted">Nothing {active ? 'matches these filters' : 'yet'}.</td></tr>}
          {rows.map((r) => (
            <tr key={r.id}><td className="small">{dateTime(r.created_at)}</td><td>{r.name || 'Customer'}</td><td>{AUDIT_LABELS[r.action] || r.action}</td><td className="small muted">{r.detail}</td></tr>
          ))}
        </tbody>
      </table>
      <div className="no-print"><Pager page={page} pages={pages} href={href} /></div>
    </>
  );
}
