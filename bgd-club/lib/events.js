import crypto from 'node:crypto';
import { q, tx, logActivity } from './db';
import { TZ, dayLK, fillTemplate, memberNo } from './format';
import { sendSms, smsNumber, smsReady } from './sms';

// Events and personal invitations. Each invited member has one invitation per event with its own token; the
// SMS carries their link (SITE_URL/i/<token>), which opens the invitation with their name on it.

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789'; // no 0/O, 1/l/I, so it reads cleanly
const TOKEN_LENGTH = 8; // 57^8 ≈ 1.1 × 10^14: not guessable, and short enough to keep the SMS to one part

export function newToken() {
  const out = [];
  while (out.length < TOKEN_LENGTH) {
    for (const b of crypto.randomBytes(16)) {
      // Rejection sampling, so every character is equally likely.
      if (b < 57 * 4 && out.length < TOKEN_LENGTH) out.push(ALPHABET[b % 57]);
    }
  }
  return out.join('');
}

export function isToken(t) {
  return typeof t === 'string' && t.length === TOKEN_LENGTH && [...t].every((c) => ALPHABET.includes(c));
}

export function siteBase() {
  return (process.env.SITE_URL || 'http://localhost:3000').replace(/\/+$/, '');
}

export function inviteUrl(token) {
  return `${siteBase()}/i/${token}`;
}

// A link of the real length, for SMS previews and the cost estimate.
export function sampleInviteUrl() {
  return inviteUrl('Ab3dE6fG');
}

// Sri Lanka has no daylight saving, so a date and time there is always +05:30.
export function startsAtFromLK(date, time) {
  return `${date}T${time}:00+05:30`;
}

const part = (d, opts) => new Intl.DateTimeFormat('en-GB', { timeZone: TZ, ...opts }).format(new Date(d));
const ordinal = (n) => {
  const s = n % 100 >= 11 && n % 100 <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] || 'th');
  return `${n}${s}`;
};

// Every way the event date is written: on the card, in the SMS and in the edit form.
export function eventWhen(startsAt) {
  const day = Number(part(startsAt, { day: 'numeric' }));
  const month = part(startsAt, { month: 'long' });
  const time = part(startsAt, { hour: '2-digit', minute: '2-digit', hour12: false });
  return {
    day: `${ordinal(day)} ${month}`, // 5th December
    weekday: part(startsAt, { weekday: 'long' }), // Saturday
    time, // 10:30
    short: `${part(startsAt, { weekday: 'short' })} ${day} ${part(startsAt, { month: 'short' })}, ${time}`, // Sat 5 Dec, 10:30
    full: part(startsAt, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }), // Saturday 5 December 2026
    dateInput: new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date(startsAt)), // 2026-12-05
    timeInput: time,
  };
}

// The invitation stays open to answer until the end of the event day (18 hours after it starts is enough).
export function eventOver(startsAt, now = Date.now()) {
  return now > new Date(startsAt).getTime() + 18 * 3600 * 1000;
}

export function defaultInviteSms(event) {
  return `{first_name}, you are invited to ${event.name}. ${eventWhen(event.starts_at).short} onwards. Your personal invitation: {link}`;
}

// Reads and checks the event form. Returns { values } or { error }.
export function readEventForm(formData) {
  const get = (k, max) => String(formData.get(k) || '').trim().slice(0, max);
  const v = {
    name: get('name', 60),
    date: get('date', 10),
    time: get('time', 5),
    venue: get('venue', 120),
    tagline: get('tagline', 120),
    details: get('details', 600),
    map_url: get('map_url', 500),
  };
  if (v.name.length < 2) return { error: 'Give the event a name.' };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v.date) || Number.isNaN(Date.parse(v.date))) return { error: 'Choose the date of the event.' };
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(v.time)) return { error: 'Choose the time it starts.' };
  if (v.map_url && !/^https:\/\/\S+$/.test(v.map_url)) return { error: 'The map link must start with https://' };
  return { values: { ...v, starts_at: startsAtFromLK(v.date, v.time) } };
}

export async function getEvent(id) {
  const { rows } = await q('SELECT * FROM events WHERE id = $1', [Number(id) || 0]);
  return rows[0] || null;
}

const STATS_SQL = `count(*) FILTER (WHERE i.sent_at IS NOT NULL)::int AS sent,
  count(*)::int AS invited,
  count(*) FILTER (WHERE i.opened_at IS NOT NULL)::int AS opened,
  count(*) FILTER (WHERE i.rsvp = 'YES')::int AS yes,
  count(*) FILTER (WHERE i.rsvp = 'NO')::int AS no,
  count(*) FILTER (WHERE i.checked_in_at IS NOT NULL)::int AS checked_in`;

export async function listEvents() {
  const { rows } = await q(
    `SELECT e.*, s.* FROM events e
     LEFT JOIN LATERAL (SELECT ${STATS_SQL} FROM invitations i WHERE i.event_id = e.id) s ON true
     ORDER BY e.starts_at DESC LIMIT 100`
  );
  return rows;
}

export async function eventStats(id) {
  const { rows } = await q(`SELECT ${STATS_SQL} FROM invitations i WHERE i.event_id = $1`, [id]);
  return rows[0];
}

// Makes sure each member has an invitation to the event and returns { memberId: token }.
export async function ensureInvitations(db, eventId, memberIds) {
  if (memberIds.length === 0) return {};
  for (let attempt = 0; attempt < 3; attempt++) {
    // ON CONFLICT DO NOTHING covers both an existing invitation and the (very unlikely) clash of two tokens.
    await db.query(
      `INSERT INTO invitations (event_id, member_id, token)
       SELECT $1, u.member_id, u.token FROM unnest($2::int[], $3::text[]) AS u(member_id, token)
       ON CONFLICT DO NOTHING`,
      [eventId, memberIds, memberIds.map(() => newToken())]
    );
    const { rows } = await db.query('SELECT member_id, token FROM invitations WHERE event_id = $1 AND member_id = ANY($2::int[])', [eventId, memberIds]);
    if (rows.length === memberIds.length) return Object.fromEntries(rows.map((r) => [r.member_id, r.token]));
  }
  throw new Error('Could not create invitation links.');
}

// One member's invitation, for the guest list's "Add a guest".
export async function inviteMember(eventId, memberId) {
  return tx(async (db) => (await ensureInvitations(db, eventId, [memberId]))[memberId]);
}

// Everything the invitation page shows. Null when the link is wrong.
export async function invitationByToken(token) {
  if (!isToken(token)) return null;
  const { rows } = await q(
    `SELECT i.id, i.token, i.rsvp, i.rsvp_at, i.open_count, i.checked_in_at,
            e.id AS event_id, e.name AS event_name, e.starts_at, e.venue, e.tagline, e.details, e.map_url,
            m.id AS member_id, m.full_name, m.founding, m.points_balance, m.marketing_opt_in, t.name AS tier
     FROM invitations i JOIN events e ON e.id = i.event_id JOIN members m ON m.id = i.member_id
     LEFT JOIN tiers t ON t.id = m.tier_id WHERE i.token = $1`,
    [token]
  );
  return rows[0] || null;
}

export async function recordOpen(id) {
  await q('UPDATE invitations SET opened_at = COALESCE(opened_at, now()), last_opened_at = now(), open_count = open_count + 1 WHERE id = $1', [id]);
}

export async function setRsvp(token, answer) {
  const { rows } = await q(
    `UPDATE invitations i SET rsvp = $2, rsvp_at = now(), opened_at = COALESCE(opened_at, now())
     FROM events e WHERE e.id = i.event_id AND i.token = $1 RETURNING i.id, i.member_id, e.name, e.starts_at`,
    [token, answer]
  );
  return rows[0] || null;
}

export async function setCheckIn(invitationId, userId, undo = false) {
  const { rows } = await q(
    undo
      ? 'UPDATE invitations SET checked_in_at = NULL, checked_in_by = NULL WHERE id = $1 RETURNING event_id, member_id'
      : 'UPDATE invitations SET checked_in_at = now(), checked_in_by = $2 WHERE id = $1 AND checked_in_at IS NULL RETURNING event_id, member_id',
    undo ? [invitationId] : [invitationId, userId]
  );
  return rows[0] || null;
}

// After a broadcast batch: mark the invitations whose SMS went out.
export async function markInvitationsSent(messageIds) {
  if (messageIds.length === 0) return;
  await q(
    `UPDATE invitations i SET sent_at = now() FROM messages g JOIN broadcasts b ON b.id = g.broadcast_id
     WHERE g.id = ANY($1::int[]) AND g.status = 'SENT' AND b.event_id IS NOT NULL
       AND i.event_id = b.event_id AND i.member_id = g.member_id AND i.sent_at IS NULL`,
    [messageIds]
  );
}

// Texts one member their invitation (the guest list's "Text invitation"), in the same words as the invitation
// broadcast. Returns { ok, firstName } or { error }.
export async function sendInvitationSms(invitationId, userId) {
  const { rows } = await q(
    `SELECT i.id, i.token, i.member_id, i.sent_at, e.name, e.starts_at, m.full_name, m.phone
     FROM invitations i JOIN events e ON e.id = i.event_id JOIN members m ON m.id = i.member_id WHERE i.id = $1`,
    [invitationId]
  );
  const inv = rows[0];
  if (!inv) return { error: 'That invitation no longer exists.' };
  if (!smsReady()) return { error: 'Text.lk is not connected.' };
  if (!smsNumber(inv.phone)) return { error: 'Invitations by SMS go only to Sri Lankan mobiles. Copy the link and send it on WhatsApp.' };
  if (eventOver(inv.starts_at)) return { error: `${inv.name} has already happened.` };
  // A second tap within a minute is a double tap, not a resend.
  if (inv.sent_at && Date.now() - new Date(inv.sent_at).getTime() < 60 * 1000) return { error: 'Sent a moment ago. Wait a minute to send it again.' };
  const firstName = String(inv.full_name || '').trim().split(/\s+/)[0];
  const body = fillTemplate(defaultInviteSms({ name: inv.name, starts_at: inv.starts_at }), { first_name: firstName, link: inviteUrl(inv.token) });
  const r = await sendSms(inv.phone, body);
  await q(
    `INSERT INTO messages (member_id, kind, for_date, phone, body, status, provider_ref, error, sent_by)
     VALUES ($1, 'MANUAL', $2, $3, $4, $5, $6, $7, $8)`,
    [inv.member_id, dayLK(), inv.phone, body, r.ok ? 'SENT' : r.unsure ? 'PENDING' : 'FAILED', r.ok ? r.ref : null, r.ok ? '' : r.error, userId]
  );
  if (r.ok || r.unsure) await q('UPDATE invitations SET sent_at = now() WHERE id = $1', [inv.id]);
  await logActivity(userId, 'event.invite_sms', `${memberNo(inv.member_id)} ${inv.name}: ${r.ok ? 'sent' : r.error}`);
  return r.ok ? { ok: true, firstName } : { error: r.error };
}

// A calendar file for the invitation's "Add to calendar".
export function eventIcs(inv, url) {
  const stamp = (d) => new Date(d).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const esc = (s) => String(s || '').replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/([,;])/g, '\\$1');
  const start = new Date(inv.starts_at);
  const end = new Date(start.getTime() + 4 * 3600 * 1000);
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Branded Gallery Dept.//Invitations//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:invitation-${inv.id}@brandedgallerydept`,
    `DTSTAMP:${stamp(Date.now())}`,
    `DTSTART:${stamp(start)}`,
    `DTEND:${stamp(end)}`,
    `SUMMARY:${esc(`${inv.event_name} by Branded Gallery Dept.`)}`,
    `LOCATION:${esc(inv.venue || 'Branded Gallery Dept.')}`,
    `DESCRIPTION:${esc([inv.tagline, `Your invitation: ${url}`].filter(Boolean).join('\n'))}`,
    `URL:${url}`,
    'BEGIN:VALARM', 'TRIGGER:-PT3H', 'ACTION:DISPLAY', `DESCRIPTION:${esc(inv.event_name)} today`, 'END:VALARM',
    'END:VEVENT', 'END:VCALENDAR', '',
  ].join('\r\n');
}
