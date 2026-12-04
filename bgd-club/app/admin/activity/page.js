import Link from 'next/link';
import { q } from '@/lib/db';
import { requireUser } from '@/lib/auth';
import { dateTime } from '@/lib/format';
import Pager from '../Pager';
import SettingsTabs from '../SettingsTabs';

const PAGE = 50;

const LABELS = {
  'member.registered': 'Member registered by QR', 'member.created': 'Member registered at counter', 'member.updated': 'Member details edited',
  'member.membership': 'Membership changed', 'member.deleted': 'Member deleted', 'purchase.added': 'Purchase recorded', 'purchase.refunded': 'Refund recorded',
  'purchase.edited': 'Purchase corrected', 'purchase.deleted': 'Purchase removed',
  'tier.created': 'Tier added', 'tier.updated': 'Tier edited', 'tier.deleted': 'Tier deleted', 'settings.updated': 'Settings changed',
  'user.login': 'Signed in', 'user.created': 'Team member added', 'user.updated': 'Team member changed', 'user.password_reset': 'Password reset',
  'user.password_changed': 'Password changed', 'members.exported': 'Members exported',
  'sms.birthdays': 'Birthday SMS sent', 'sms.test': 'Test SMS sent', 'sms.sent': 'SMS sent to member', 'sms.welcome': 'Welcome SMS sent',
  'broadcast.created': 'Broadcast started', 'broadcast.done': 'Broadcast finished', 'broadcast.stopped': 'Broadcast stopped',
  'points.code_sent': 'Points code sent', 'points.redeemed': 'Points used', 'points.adjusted': 'Points adjusted', 'points.expired': 'Points expired',
};

export default async function Activity({ searchParams }) {
  await requireUser('OWNER');
  const sp = await searchParams;
  const f = {
    who: String(sp.who || ''),
    what: LABELS[sp.what] ? sp.what : '',
    q: String(sp.q || '').trim().slice(0, 100),
  };
  const page = Math.max(1, Number(sp.page) || 1);

  const where = [];
  const params = [];
  if (f.who === 'none') where.push('a.user_id IS NULL');
  else if (f.who) { params.push(Number(f.who) || 0); where.push(`a.user_id = $${params.length}`); }
  if (f.what) { params.push(f.what); where.push(`a.action = $${params.length}`); }
  if (f.q) { params.push(`%${f.q}%`); where.push(`a.detail ILIKE $${params.length}`); }
  const w = where.length ? `WHERE ${where.join(' AND ')}` : '';

  const [{ rows: count }, { rows }, { rows: users }] = await Promise.all([
    q(`SELECT count(*)::int AS n FROM activity_log a ${w}`, params),
    q(`SELECT a.*, u.name FROM activity_log a LEFT JOIN users u ON u.id = a.user_id ${w}
       ORDER BY a.created_at DESC, a.id DESC LIMIT ${PAGE} OFFSET ${(page - 1) * PAGE}`, params),
    q('SELECT id, name FROM users ORDER BY name'),
  ]);
  const total = count[0].n;
  const pages = Math.max(1, Math.ceil(total / PAGE));
  const active = Boolean(f.who || f.what || f.q);
  const qs = (p) => {
    const u = new URLSearchParams(Object.entries(f).filter(([, v]) => v));
    if (p > 1) u.set('page', String(p));
    const str = u.toString();
    return `/admin/activity${str ? `?${str}` : ''}`;
  };

  return (
    <>
      <SettingsTabs />
      <div className="page-head"><div><h1>Activity</h1><p>{total} {total === 1 ? 'action' : 'actions'}{active ? ' matching your filters' : ' in the console'}.</p></div></div>
      <form className="filters" method="get">
        <input type="search" name="q" defaultValue={f.q} placeholder="Search details, e.g. BGD-0012" />
        <select name="who" defaultValue={f.who} aria-label="Who">
          <option value="">Everyone</option>
          {users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
          <option value="none">No team member (customer or system)</option>
        </select>
        <select name="what" defaultValue={f.what} aria-label="What">
          <option value="">Every action</option>
          {Object.entries(LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <button className="btn" type="submit">Filter</button>
        {active && <Link className="btn ghost" href="/admin/activity">Clear</Link>}
      </form>
      <table className="t">
        <thead><tr><th>When</th><th>Who</th><th>What</th><th className="hide-sm">Detail</th></tr></thead>
        <tbody>
          {rows.length === 0 && <tr><td colSpan={4} className="muted">Nothing {active ? 'matches these filters' : 'yet'}.</td></tr>}
          {rows.map((r) => (
            <tr key={r.id}><td className="small">{dateTime(r.created_at)}</td><td>{r.name || 'Customer'}</td><td>{LABELS[r.action] || r.action}</td><td className="hide-sm small muted">{r.detail}</td></tr>
          ))}
        </tbody>
      </table>
      <Pager page={page} pages={pages} href={qs} />
    </>
  );
}
