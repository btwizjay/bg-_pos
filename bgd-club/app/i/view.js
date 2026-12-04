import { memberNo } from '@/lib/format';
import { memberQrSvg } from '@/lib/qr';
import { eventOver, eventWhen } from '@/lib/events';

// The plain values the invitation shows. No mobile number or other contact details reach the page.
export async function invitationView(inv, { preview = false } = {}) {
  const when = eventWhen(inv.starts_at);
  const no = memberNo(inv.member_id);
  const fullName = String(inv.full_name || '').trim();
  return {
    token: inv.token,
    preview,
    firstName: fullName.split(/\s+/)[0] || 'Friend',
    fullName,
    memberNo: no,
    tier: inv.tier || '',
    founding: Boolean(inv.founding),
    points: Number(inv.points_balance || 0),
    optedIn: Boolean(inv.marketing_opt_in),
    eventName: inv.event_name,
    day: when.day,
    weekday: when.weekday,
    time: when.time,
    tagline: inv.tagline || '',
    venue: inv.venue || '',
    details: inv.details || '',
    mapUrl: inv.map_url || '',
    rsvp: inv.rsvp || null,
    over: eventOver(inv.starts_at),
    // Opened before: go straight to the card (the door, a second look), with a way to open the envelope again.
    opened: inv.open_count > 0,
    // The entry pass is the member number, the same code as the printed ticket, so any scanner in the console finds them.
    qr: await memberQrSvg(no),
  };
}
