'use server';

import { q, logActivity } from '@/lib/db';
import { memberNo } from '@/lib/format';
import { allow } from '@/lib/rate-limit';
import { eventOver, invitationByToken, isToken, setRsvp } from '@/lib/events';

// The member answers from their invitation. The token in the link is the only key, so it is checked and
// rate limited; it changes nothing but this one invitation's answer.
export async function rsvpAction(token, answer) {
  if (!isToken(token) || !['YES', 'NO'].includes(answer)) return { error: 'That did not work. Please try again.' };
  if (!allow(`rsvp:${token}`, 20)) return { error: 'Too many changes. Please try again in a few minutes.' };
  const inv = await invitationByToken(token);
  if (!inv) return { error: 'This invitation no longer exists.' };
  if (eventOver(inv.starts_at)) return { error: `${inv.event_name} has already happened.` };
  const r = await setRsvp(token, answer);
  if (!r) return { error: 'That did not work. Please try again.' };
  await logActivity(null, 'event.rsvp', `${memberNo(r.member_id)} ${answer === 'YES' ? 'is coming to' : 'cannot come to'} ${r.name}.`);
  return { ok: true, rsvp: answer };
}

// One tap to stop SMS updates (broadcasts and invitations), so every invitation SMS has a way to stop.
export async function stopSmsAction(token) {
  if (!isToken(token)) return { error: 'That did not work. Please try again.' };
  if (!allow(`stop:${token}`, 5)) return { error: 'Please try again in a few minutes.' };
  const { rows } = await q(
    `UPDATE members m SET marketing_opt_in = false, updated_at = now() FROM invitations i
     WHERE i.token = $1 AND m.id = i.member_id AND m.marketing_opt_in RETURNING m.id`,
    [token]
  );
  if (rows[0]) await logActivity(null, 'member.sms_stopped', `${memberNo(rows[0].id)} stopped SMS updates from their invitation.`);
  return { ok: true };
}
