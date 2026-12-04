import { eventWhen } from '@/lib/events';
import { saveEventAction } from './actions';

// The event form, for a new event and for editing one. A new form starts with Launch Arc's details.
export default function EventForm({ event }) {
  const when = event ? eventWhen(event.starts_at) : null;
  const v = event || { name: 'Launch Arc', venue: 'Branded Gallery Dept.', tagline: 'World’s finest brands on A1', details: '', map_url: 'https://share.google/zWibCdmXAq6ntBxHq' };
  return (
    <form action={saveEventAction} className="form">
      {event && <input type="hidden" name="id" value={event.id} />}
      <div className="form cols">
        <div className="field"><label htmlFor="name">Event</label><input id="name" name="name" required maxLength={60} defaultValue={v.name} /></div>
        <div className="field"><label htmlFor="date">Date</label><input id="date" name="date" type="date" required defaultValue={when ? when.dateInput : '2026-12-05'} /></div>
        <div className="field"><label htmlFor="time">Starts at</label><input id="time" name="time" type="time" required defaultValue={when ? when.timeInput : '10:30'} /><div className="hint">Sri Lanka time. The card says &ldquo;10:30 onwards&rdquo;.</div></div>
      </div>
      <div className="form cols">
        <div className="field"><label htmlFor="tagline">Line under the date</label><input id="tagline" name="tagline" maxLength={120} defaultValue={v.tagline} /></div>
        <div className="field"><label htmlFor="venue">Venue</label><input id="venue" name="venue" maxLength={120} defaultValue={v.venue} /></div>
        <div className="field"><label htmlFor="map_url">Map link</label><input id="map_url" name="map_url" type="url" maxLength={500} placeholder="https://maps.app.goo.gl/…" defaultValue={v.map_url} /><div className="hint">Optional. Shows a Directions button.</div></div>
      </div>
      <div className="field"><label htmlFor="details">A note on the invitation</label><textarea id="details" name="details" maxLength={600} defaultValue={v.details} placeholder="Optional, for example: Drinks and music from 10:30. Your points work on the day." /></div>
      <div className="actions"><button className="btn" type="submit">{event ? 'Save event' : 'Create event'}</button></div>
    </form>
  );
}
