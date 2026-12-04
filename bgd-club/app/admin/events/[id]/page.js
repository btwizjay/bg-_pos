import Link from 'next/link';
import { notFound } from 'next/navigation';
import { q } from '@/lib/db';
import { requireUser } from '@/lib/auth';
import { dateTime, displayPhone, memberNo, parseMemberNo, pts } from '@/lib/format';
import { eventOver, eventStats, eventWhen, getEvent, inviteUrl } from '@/lib/events';
import Flash from '../../Flash';
import Pager from '../../Pager';
import EventForm from '../EventForm';
import CopyLink from '../CopyLink';
import { addGuestAction, checkInAction, textInviteAction } from '../actions';

const PAGE = 30;
const SHOW = {
  '': 'Everyone invited',
  yes: 'Coming',
  no: 'Not coming',
  none: 'No answer yet',
  unopened: 'Not opened',
  arrived: 'Arrived',
  unsent: 'SMS not sent',
};
const SHOW_SQL = {
  yes: "i.rsvp = 'YES'",
  no: "i.rsvp = 'NO'",
  none: 'i.rsvp IS NULL',
  unopened: 'i.opened_at IS NULL',
  arrived: 'i.checked_in_at IS NOT NULL',
  unsent: 'i.sent_at IS NULL',
};

export async function generateMetadata({ params }) {
  const e = await getEvent((await params).id);
  return { title: `${e ? e.name : 'Event'} | Branded Gallery Dept. Console` };
}

// One event: the numbers, the guest list (also the door list: search, or scan an entry pass, and tap Arrived),
// and for the owner, sending the invitations and editing the event.
export default async function EventPage({ params, searchParams }) {
  const user = await requireUser();
  const owner = user.role === 'OWNER';
  const e = await getEvent((await params).id);
  if (!e) notFound();
  const sp = await searchParams;
  const f = { q: String(sp.q || '').trim(), show: SHOW_SQL[sp.show] ? sp.show : '' };
  const page = Math.max(1, Number(sp.page) || 1);

  const where = ['i.event_id = $1'];
  const args = [e.id];
  if (f.show) where.push(SHOW_SQL[f.show]);
  if (f.q) {
    // The entry pass QR code is the member number, so a scan into this box finds the guest.
    const id = parseMemberNo(f.q);
    const digits = f.q.replace(/\D/g, '');
    args.push(`%${f.q}%`);
    let cond = `(m.full_name ILIKE $${args.length}`;
    if (digits.length >= 4 && !/bgd/i.test(f.q)) { args.push(`%${digits.replace(/^(94|0)/, '')}%`); cond += ` OR m.phone LIKE $${args.length}`; }
    if (id) { args.push(id); cond += ` OR m.id = $${args.length}`; }
    where.push(`${cond})`);
  }
  const [stats, { rows }] = await Promise.all([
    eventStats(e.id),
    q(`SELECT i.*, m.full_name, m.phone, t.name AS tier, u.name AS checked_in_name, count(*) OVER ()::int AS n
       FROM invitations i JOIN members m ON m.id = i.member_id LEFT JOIN tiers t ON t.id = m.tier_id
       LEFT JOIN users u ON u.id = i.checked_in_by
       WHERE ${where.join(' AND ')}
       ORDER BY (i.rsvp = 'YES') DESC NULLS LAST, m.full_name LIMIT ${PAGE} OFFSET ${(page - 1) * PAGE}`, args),
  ]);
  const pages = Math.max(1, Math.ceil((rows[0]?.n || 0) / PAGE));
  const when = eventWhen(e.starts_at);
  const over = eventOver(e.starts_at);
  const qs = (p) => {
    const u = new URLSearchParams();
    if (f.q) u.set('q', f.q);
    if (f.show) u.set('show', f.show);
    if (p > 1) u.set('page', String(p));
    const s = u.toString();
    return `/admin/events/${e.id}${s ? `?${s}` : ''}`;
  };

  return (
    <>
      <div className="page-head">
        <div>
          <p className="small muted" style={{ margin: 0 }}><Link href="/admin/events">Events</Link> / {e.name}</p>
          <h1>{e.name}</h1>
          <p>{when.full}, {when.time} onwards{e.venue ? ` · ${e.venue}` : ''}{over ? ' · over' : ''}</p>
        </div>
        <div className="actions">
          <a className="btn ghost" href={`/i/preview/${e.id}`} target="_blank" rel="noreferrer">Preview the invitation</a>
          {owner && !over && <Link className="btn" href={`/admin/broadcasts?event=${e.id}`}>Send invitations by SMS</Link>}
        </div>
      </div>
      <Flash ok={sp.ok} err={sp.err} />

      <div className="kpis">
        <div className="kpi"><div className="l">SMS sent</div><div className="v">{pts(stats.sent)}</div></div>
        <div className="kpi"><div className="l">Opened</div><div className="v">{pts(stats.opened)}</div></div>
        <div className="kpi"><div className="l">Coming</div><div className="v">{pts(stats.yes)}</div></div>
        <div className="kpi"><div className="l">Not coming</div><div className="v">{pts(stats.no)}</div></div>
        <div className="kpi"><div className="l">Arrived</div><div className="v">{pts(stats.checked_in)}</div></div>
      </div>

      <div className="card">
        <h2>Guest list</h2>
        <form className="filters" method="get">
          <input type="search" name="q" defaultValue={f.q} placeholder="Name, mobile or member number, or scan the entry pass" autoComplete="off" />
          <select name="show" defaultValue={f.show} aria-label="Show">
            {Object.entries(SHOW).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
          </select>
          <button className="btn" type="submit">Find</button>
          {(f.q || f.show) && <Link className="btn ghost" href={`/admin/events/${e.id}`}>Clear</Link>}
        </form>
        <div className="table-scroll">
          <table className="t">
            <thead><tr><th>Guest</th><th>Answer</th><th className="hide-sm">Invitation</th><th className="right">At the door</th></tr></thead>
            <tbody>
              {rows.length === 0 && <tr><td colSpan={4} className="muted">{stats.invited ? 'No guests match.' : 'Nobody has been invited yet.'}</td></tr>}
              {rows.map((r) => (
                <tr key={r.id}>
                  <td>
                    <Link href={`/admin/members/${r.member_id}`}>{r.full_name}</Link>
                    <div className="small muted">{memberNo(r.member_id)}{r.tier ? ` · ${r.tier}` : ''} · {displayPhone(r.phone)}</div>
                  </td>
                  <td className="small">
                    {r.rsvp === 'YES' ? <span className="pill dark">Coming</span> : r.rsvp === 'NO' ? <span className="pill">Not coming</span> : <span className="muted">No answer</span>}
                    {r.rsvp_at && <div className="muted">{dateTime(r.rsvp_at)}</div>}
                  </td>
                  <td className="small hide-sm">
                    <div>{r.sent_at ? `SMS sent ${dateTime(r.sent_at)}` : 'SMS not sent'}</div>
                    <div className="muted">{r.opened_at ? `Opened ${r.open_count === 1 ? 'once' : `${pts(r.open_count)} times`}, first ${dateTime(r.opened_at)}` : 'Not opened'}</div>
                    {owner && (
                      <div className="actions" style={{ marginTop: 6, gap: 6 }}>
                        <CopyLink url={inviteUrl(r.token)} />
                        {!over && (
                          <form action={textInviteAction}>
                            <input type="hidden" name="id" value={r.id} />
                            <input type="hidden" name="event_id" value={e.id} />
                            <button className="btn ghost small" type="submit">{r.sent_at ? 'Text again' : 'Text invitation'}</button>
                          </form>
                        )}
                      </div>
                    )}
                  </td>
                  <td className="right small">
                    <form action={checkInAction}>
                      <input type="hidden" name="id" value={r.id} />
                      {r.checked_in_at
                        ? <><div><b>Arrived</b> {dateTime(r.checked_in_at).split(', ')[1]}</div><div className="muted">{r.checked_in_name || ''}</div><input type="hidden" name="undo" value="1" /><button className="btn ghost small" type="submit" style={{ marginTop: 4 }}>Undo</button></>
                        : <button className="btn small" type="submit">Arrived</button>}
                    </form>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Pager page={page} pages={pages} href={qs} />
      </div>

      {owner && (
        <>
          <div className="card">
            <h2>Add a guest</h2>
            <p className="small muted" style={{ marginTop: 0 }}>Invite one member: a test to your own number, someone who joined at the counter, or someone who asked to come. To invite everyone who opted in, use <Link href={`/admin/broadcasts?event=${e.id}`}>Broadcasts</Link>.</p>
            <form action={addGuestAction} className="filters" style={{ marginBottom: 0, alignItems: 'center' }}>
              <input type="hidden" name="event_id" value={e.id} />
              <input name="who" required placeholder="Mobile or member number" autoComplete="off" style={{ minWidth: 260 }} />
              {!over && <label className="small" style={{ display: 'flex', gap: 6, alignItems: 'center' }}><input type="checkbox" name="text" defaultChecked /> Text them the invitation now</label>}
              <button className="btn" type="submit">Add to guest list</button>
            </form>
          </div>
          <details className="card">
            <summary style={{ cursor: 'pointer', fontWeight: 700 }}>Edit the event</summary>
            <div style={{ marginTop: 14 }}><EventForm event={e} /></div>
          </details>
        </>
      )}
    </>
  );
}
