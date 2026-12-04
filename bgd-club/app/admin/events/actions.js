'use server';

import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { q, logActivity } from '@/lib/db';
import { requireUser } from '@/lib/auth';
import { memberNo, normalizePhone, parseMemberNo } from '@/lib/format';
import { getEvent, inviteMember, readEventForm, sendInvitationSms, setCheckIn } from '@/lib/events';

// Owner only: create and edit events.
export async function saveEventAction(formData) {
  const user = await requireUser('OWNER');
  const id = Number(formData.get('id')) || null;
  const back = id ? `/admin/events/${id}` : '/admin/events';
  const { values: v, error } = readEventForm(formData);
  if (error) redirect(`${back}?err=${encodeURIComponent(error)}`);
  if (id) {
    const { rowCount } = await q(
      'UPDATE events SET name=$1, starts_at=$2, venue=$3, tagline=$4, details=$5, map_url=$6 WHERE id=$7',
      [v.name, v.starts_at, v.venue, v.tagline, v.details, v.map_url, id]
    );
    if (!rowCount) redirect('/admin/events?err=That+event+no+longer+exists.');
    await logActivity(user.id, 'event.updated', `${v.name} (event ${id}) updated.`);
    redirect(`/admin/events/${id}?ok=${encodeURIComponent('Event saved. Invitations already sent show the new details.')}`);
  }
  const { rows } = await q(
    'INSERT INTO events (name, starts_at, venue, tagline, details, map_url, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id',
    [v.name, v.starts_at, v.venue, v.tagline, v.details, v.map_url, user.id]
  );
  await logActivity(user.id, 'event.created', `${v.name} (event ${rows[0].id}) created.`);
  redirect(`/admin/events/${rows[0].id}?ok=${encodeURIComponent('Event created. Preview the invitation, then send it from Broadcasts.')}`);
}

// Anyone signed in (the door may be run by staff): mark a guest as arrived, or undo it.
export async function checkInAction(formData) {
  const user = await requireUser();
  const r = await setCheckIn(Number(formData.get('id')), user.id, formData.get('undo') === '1');
  if (r) {
    await logActivity(user.id, formData.get('undo') === '1' ? 'event.checkin_undone' : 'event.checkin', `${memberNo(r.member_id)} at event ${r.event_id}.`);
    revalidatePath(`/admin/events/${r.event_id}`);
  }
}

// Owner only: invite one member by mobile or member number, for example someone who did not opt in to SMS
// updates but asked to come. Their link then shows in the guest list, to send on WhatsApp or by SMS.
export async function addGuestAction(formData) {
  const user = await requireUser('OWNER');
  const eventId = Number(formData.get('event_id'));
  const back = (k, msg) => redirect(`/admin/events/${eventId}?${k}=${encodeURIComponent(msg)}`);
  if (!(await getEvent(eventId))) redirect('/admin/events?err=That+event+no+longer+exists.');
  const text = String(formData.get('who') || '').trim();
  const phone = normalizePhone(text);
  const id = /bgd/i.test(text) || !phone ? parseMemberNo(text) : null;
  const { rows } = phone && !id
    ? await q('SELECT id, full_name FROM members WHERE phone = $1', [phone])
    : await q('SELECT id, full_name FROM members WHERE id = $1', [id || 0]);
  if (!rows[0]) back('err', 'No member has that mobile or member number.');
  const token = await inviteMember(eventId, rows[0].id);
  await logActivity(user.id, 'event.guest_added', `${memberNo(rows[0].id)} invited to event ${eventId}.`);
  if (formData.get('text') === 'on') {
    const { rows: inv } = await q('SELECT id FROM invitations WHERE token = $1', [token]);
    const r = await sendInvitationSms(inv[0].id, user.id);
    if (r.error) back('err', `${rows[0].full_name} is on the guest list, but the SMS was not sent: ${r.error}`);
    back('ok', `${rows[0].full_name} is on the guest list and their invitation SMS has gone out.`);
  }
  back('ok', `${rows[0].full_name} is on the guest list. Copy their link below, or press Text invitation.`);
}

// Owner only: text one guest their invitation, for a test or a member who joined at the counter.
export async function textInviteAction(formData) {
  const user = await requireUser('OWNER');
  const id = Number(formData.get('id'));
  const eventId = Number(formData.get('event_id'));
  const r = await sendInvitationSms(id, user.id);
  const msg = r.error ? `err=${encodeURIComponent(r.error)}` : `ok=${encodeURIComponent(`Invitation SMS sent to ${r.firstName}.`)}`;
  redirect(`/admin/events/${eventId}?${msg}`);
}
