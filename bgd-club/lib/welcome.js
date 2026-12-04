import { q, logActivity } from './db';
import { getSettings } from './settings';
import { memberNo, dayLK, fillTemplate, pts } from './format';
import { sendSms, smsNumber, smsReady } from './sms';

export const DEFAULT_WELCOME_SMS = 'Welcome to Branded Gallery Dept., {first_name}! Each time you come back, give the cashier your mobile number to earn points. See you at Launch Arc.';

export function welcomeText(template, m) {
  return fillTemplate(template || DEFAULT_WELCOME_SMS, {
    first_name: String(m.full_name || '').trim().split(' ')[0],
    member_no: memberNo(m.id),
    tier: m.tier || '',
    points: pts(m.points_balance),
  });
}

// Sends the welcome SMS to a member who has just joined, at most once per member. Registration calls it
// after the counter screen has moved on, so Text.lk never slows the cashier down. Never throws.
// invite: { id, url } for a member who joined from the invitation card QR; their link goes on the end of the SMS.
export async function sendWelcomeSms(memberId, userId = null, invite = null) {
  try {
    const s = await getSettings();
    if (s.welcome_sms_on !== 'true' || !smsReady()) return;
    const { rows } = await q('SELECT m.id, m.full_name, m.phone, t.name AS tier FROM members m LEFT JOIN tiers t ON t.id = m.tier_id WHERE m.id=$1', [memberId]);
    const m = rows[0];
    if (!m || !smsNumber(m.phone)) return;
    const body = welcomeText(s.welcome_sms_text, m) + (invite ? ` Your invitation: ${invite.url}` : '');
    const { rows: claimed } = await q(
      `INSERT INTO messages (member_id, kind, for_date, phone, body, sent_by) VALUES ($1, 'WELCOME', $2, $3, $4, $5)
       ON CONFLICT (member_id) WHERE kind = 'WELCOME' DO NOTHING RETURNING id`,
      [m.id, dayLK(), m.phone, body, userId]
    );
    if (!claimed[0]) return;
    const r = await sendSms(m.phone, body);
    await q(`UPDATE messages SET status=$1, provider_ref=$2, error=$3, updated_at=now() WHERE id=$4`,
      [r.ok ? 'SENT' : r.unsure ? 'PENDING' : 'FAILED', r.ok ? r.ref : null, r.ok ? '' : r.error, claimed[0].id]);
    if (r.ok && invite) await q('UPDATE invitations SET sent_at = COALESCE(sent_at, now()) WHERE id = $1', [invite.id]);
    await logActivity(userId, 'sms.welcome', `${memberNo(m.id)}: ${r.ok ? 'sent' : r.error}`);
  } catch (e) {
    console.error('Welcome SMS failed', e);
  }
}
