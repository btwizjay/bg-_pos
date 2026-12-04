import Link from 'next/link';
import { q } from '@/lib/db';
import { requireUser } from '@/lib/auth';
import { memberNo, displayPhone, dateOnly, rs, birthdayLabel } from '@/lib/format';
import { memberFilters, DAYS_TO_BIRTHDAY_SQL } from '@/lib/members';
import Flash from '../Flash';
import Pager from '../Pager';

const PAGE = 25;

export default async function Members({ searchParams }) {
  const user = await requireUser();
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page) || 1);
  const { f, active, where: w, params, order, qs } = memberFilters(sp);

  const [{ rows: countRows }, { rows }, { rows: tiers }] = await Promise.all([
    q(`SELECT count(*)::int AS n FROM members m ${w}`, params),
    q(`SELECT m.*, t.name AS tier, CASE WHEN m.birthday IS NOT NULL THEN ${DAYS_TO_BIRTHDAY_SQL} END AS days_to_birthday
       FROM members m LEFT JOIN tiers t ON t.id = m.tier_id ${w}
       ORDER BY ${order} LIMIT ${PAGE} OFFSET ${(page - 1) * PAGE}`, params),
    q('SELECT id, name, min_spend FROM tiers ORDER BY min_spend'),
  ]);
  const total = countRows[0].n;
  const pages = Math.max(1, Math.ceil(total / PAGE));
  // What is left to the next tier: the first tier above both their current tier and their spend.
  const toNext = (m) => {
    const current = tiers.find((t) => t.id === m.tier_id);
    const next = tiers.find((t) => t.min_spend > Math.max(current ? current.min_spend : -1, m.total_spend));
    return next ? { name: next.name, toGo: next.min_spend - m.total_spend } : null;
  };

  return (
    <>
      <div className="page-head">
        <div><h1>Members</h1><p>{total} {total === 1 ? 'member' : 'members'}{active ? ' matching your filters' : ''}</p></div>
        <div className="actions">
          <Link className="btn" href="/register">Register a member</Link>
          {user.role === 'OWNER' && <a className="btn ghost" href={`/admin/members/export${qs(1)}`}>{active ? 'Export these to CSV' : 'Export CSV'}</a>}
        </div>
      </div>
      <Flash ok={sp.ok} err={sp.err} />
      <form className="filters" method="get">
        <input type="search" name="q" defaultValue={f.q} placeholder="Search name, mobile, email or member number" />
        <select name="tier" defaultValue={f.tier} aria-label="Tier">
          <option value="">All tiers</option>
          {tiers.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          <option value="none">No tier</option>
        </select>
        <select name="founding" defaultValue={f.founding} aria-label="Founding">
          <option value="">Founding and regular</option>
          <option value="yes">Founding only</option>
          <option value="no">Regular only</option>
        </select>
        <select name="whatsapp" defaultValue={f.whatsapp} aria-label="SMS updates">
          <option value="">Any SMS updates choice</option>
          <option value="yes">Wants SMS updates</option>
          <option value="no">Not opted in</option>
        </select>
        <select name="birthday" defaultValue={f.birthday} aria-label="Birthday">
          <option value="">Any birthday</option>
          <option value="week">Birthday in the next 7 days</option>
          <option value="month">Birthday in the next 30 days</option>
        </select>
        <button className="btn" type="submit">Filter</button>
        {active && <Link className="btn ghost" href="/admin/members">Clear</Link>}
      </form>
      <table className="t">
        <thead>
          <tr><th>Member</th><th>Mobile</th><th>Tier</th><th className="right hide-sm">Spend</th><th className="hide-sm">To next tier</th><th className="hide-sm">{f.birthday ? 'Birthday' : 'Joined'}</th></tr>
        </thead>
        <tbody>
          {rows.length === 0 && <tr><td colSpan={6} className="muted">No members found.</td></tr>}
          {rows.map((m) => (
            <tr key={m.id}>
              <td>
                <Link href={`/admin/members/${m.id}`}>{m.full_name}</Link>
                <div className="small muted">{memberNo(m.id)} {m.founding && <span className="pill red" style={{ marginLeft: 6 }}>Founding</span>}</div>
              </td>
              <td className="num">{displayPhone(m.phone)}</td>
              <td>{m.tier || <span className="muted">None</span>}{m.tier_locked && <span className="small muted"> (fixed)</span>}</td>
              <td className="right num hide-sm">{rs(m.total_spend)}</td>
              <td className="small hide-sm">{toNext(m) ? <><span className="num">{rs(toNext(m).toGo)}</span> <span className="muted">to {toNext(m).name}</span></> : <span className="muted">Top tier</span>}</td>
              <td className="hide-sm small">{f.birthday ? birthdayLabel(m) : dateOnly(m.created_at)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <Pager page={page} pages={pages} href={(p) => `/admin/members${qs(p)}`} />
    </>
  );
}

