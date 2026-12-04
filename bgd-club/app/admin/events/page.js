import Link from 'next/link';
import { requireUser } from '@/lib/auth';
import { pts } from '@/lib/format';
import { eventOver, eventWhen, listEvents } from '@/lib/events';
import Flash from '../Flash';
import EventForm from './EventForm';

export const metadata = { title: 'Events | Branded Gallery Dept. Console' };

// Events: each one gets personal invitations, sent by SMS from Broadcasts, and a guest list for the door.
export default async function Events({ searchParams }) {
  const user = await requireUser();
  const owner = user.role === 'OWNER';
  const sp = await searchParams;
  const events = await listEvents();

  return (
    <>
      <div className="page-head"><div><h1>Events</h1><p>Personal invitations by SMS: every member gets their own link, with their name on the invitation, and answers there.</p></div></div>
      <Flash ok={sp.ok} err={sp.err} />

      <div className="card">
        <h2>Events</h2>
        {events.length === 0 ? <p className="small muted">No events yet.{owner ? ' Create Launch Arc below.' : ''}</p> : (
          <table className="t">
            <thead><tr><th>Event</th><th className="right">Invited</th><th className="right hide-sm">Opened</th><th className="right">Coming</th><th className="right hide-sm">Not coming</th><th className="right hide-sm">Arrived</th></tr></thead>
            <tbody>
              {events.map((e) => (
                <tr key={e.id}>
                  <td><Link href={`/admin/events/${e.id}`}>{e.name}</Link><div className="small muted">{eventWhen(e.starts_at).full}, {eventWhen(e.starts_at).time}{eventOver(e.starts_at) ? ' · over' : ''}</div></td>
                  <td className="right num">{pts(e.sent)}</td>
                  <td className="right num hide-sm">{pts(e.opened)}</td>
                  <td className="right num">{pts(e.yes)}</td>
                  <td className="right num hide-sm">{pts(e.no)}</td>
                  <td className="right num hide-sm">{pts(e.checked_in)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {owner && (
        <div className="card">
          <h2>New event</h2>
          <EventForm />
        </div>
      )}
    </>
  );
}
