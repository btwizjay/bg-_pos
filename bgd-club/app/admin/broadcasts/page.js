import Link from 'next/link';
import { q } from '@/lib/db';
import { requireUser } from '@/lib/auth';
import { dateTime, pts } from '@/lib/format';
import { smsReady } from '@/lib/sms';
import { audienceFilter, countAudience, DEFAULT_BROADCAST } from '@/lib/broadcasts';
import { defaultInviteSms, eventWhen, sampleInviteUrl } from '@/lib/events';
import Flash from '../Flash';
import Pager from '../Pager';
import BroadcastComposer from './BroadcastComposer';

export const metadata = { title: 'Broadcasts | Branded Gallery Dept. Console' };

const PAGE = 20;
const STATUS = { SENDING: 'Sending', DONE: 'Sent', STOPPED: 'Stopped' };

// Broadcasts: an SMS for a drop or an event to every member who agreed to SMS updates, by tier if wanted.
export default async function Broadcasts({ searchParams }) {
  await requireUser('OWNER');
  const sp = await searchParams;
  const { f } = audienceFilter(sp);
  const page = Math.max(1, Number(sp.page) || 1);
  const [{ rows: tiers }, { rows: events }, { rows: optin }, { rows: list }] = await Promise.all([
    q('SELECT id, name FROM tiers ORDER BY min_spend'),
    // Events still to come (or happening today) can be sent as invitations.
    q("SELECT id, name, starts_at FROM events WHERE starts_at > now() - interval '18 hours' ORDER BY starts_at"),
    q("SELECT count(*) FILTER (WHERE marketing_opt_in)::int AS yes, count(*)::int AS total FROM members"),
    q(`SELECT b.*, u.name AS by_name, count(*) OVER ()::int AS n,
         (SELECT count(*) FROM messages g WHERE g.broadcast_id = b.id AND g.status = 'SENT')::int AS sent,
         (SELECT count(*) FROM messages g WHERE g.broadcast_id = b.id AND g.status = 'FAILED')::int AS failed
       FROM broadcasts b LEFT JOIN users u ON u.id = b.created_by
       ORDER BY b.created_at DESC LIMIT ${PAGE} OFFSET ${(page - 1) * PAGE}`),
  ]);
  const pages = Math.max(1, Math.ceil((list[0]?.n || 0) / PAGE));
  const event = f.event ? events.find((e) => String(e.id) === f.event) : null;
  // An event that is over (or not found) cannot be sent, so the audience is counted without it.
  if (!event) f.event = '';
  const recipients = await countAudience(f);

  return (
    <>
      <div className="page-head"><div><h1>Broadcasts</h1><p>Send an SMS about a drop or an event to members who agreed to SMS updates. {pts(optin[0].yes)} of {pts(optin[0].total)} members have.</p></div></div>
      <Flash ok={sp.ok} err={sp.err} />
      {!smsReady() && <div className="warn">Text.lk is not connected, so broadcasts cannot be sent.</div>}

      <div className="card">
        <h2>New broadcast</h2>
        <form className="filters" method="get" style={{ marginBottom: 14 }}>
          <select name="event" defaultValue={event ? f.event : ''} aria-label="Kind of broadcast">
            <option value="">A message</option>
            {events.map((e) => <option key={e.id} value={e.id}>Invitation to {e.name}, {eventWhen(e.starts_at).short}</option>)}
          </select>
          <select name="tier" defaultValue={f.tier} aria-label="Tier">
            <option value="">Every tier</option>
            {tiers.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
          <select name="founding" defaultValue={f.founding} aria-label="Founding">
            <option value="">Founding and regular</option>
            <option value="yes">Founding members only</option>
            <option value="no">Regular only</option>
          </select>
          <button className="btn ghost" type="submit">Update audience</button>
        </form>
        <p className="small muted" style={{ marginTop: 0 }}>Goes only to members who agreed to SMS updates and have a Sri Lankan mobile. Sending pauses from 21:00 to 08:00 and carries on in the morning.{event && <> Each member gets their own invitation link. Members already sent this invitation are left out, so sending it again later reaches only new members and those it failed for. <Link href={`/admin/events/${event.id}`}>Guest list</Link> · <a href={`/i/preview/${event.id}`} target="_blank" rel="noreferrer">Preview the invitation</a></>}{!events.length && <> To send an invitation with personal links, first <Link href="/admin/events">create the event</Link>.</>}</p>
        {recipients === 0
          ? <p className="small">{event ? 'Every opted-in member who matches these filters has been sent this invitation already.' : 'No opted-in members match these filters.'}</p>
          : <BroadcastComposer key={`${f.tier}-${f.founding}-${event ? event.id : ''}`} recipients={recipients} tier={f.tier} founding={f.founding}
              event={event ? String(event.id) : ''} linkSample={event ? sampleInviteUrl() : ''} defaultBody={event ? defaultInviteSms(event) : DEFAULT_BROADCAST} />}
      </div>

      <div className="card">
        <h2>Sent before</h2>
        {list.length === 0 ? <p className="small muted">No broadcasts yet.</p> : (
          <table className="t">
            <thead><tr><th>When</th><th>Message</th><th className="hide-sm">To</th><th className="right">Sent</th><th className="right hide-sm">Failed</th><th className="right">Status</th></tr></thead>
            <tbody>
              {list.map((b) => (
                <tr key={b.id}>
                  <td className="small"><Link href={`/admin/broadcasts/${b.id}`}>{dateTime(b.created_at)}</Link><div className="muted">{b.by_name || ''}</div></td>
                  <td className="small">{b.body.length > 90 ? `${b.body.slice(0, 90)}…` : b.body}</td>
                  <td className="small hide-sm">{b.audience}</td>
                  <td className="right num" style={{ whiteSpace: 'nowrap' }}>{pts(b.sent)} / {pts(b.recipients)}</td>
                  <td className="right num hide-sm">{pts(b.failed)}</td>
                  <td className="right small">{STATUS[b.status]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <Pager page={page} pages={pages} href={(p) => `/admin/broadcasts${p > 1 ? `?page=${p}` : ''}`} />
      </div>
    </>
  );
}
