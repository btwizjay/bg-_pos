import { q, logActivity } from './db';
import { getSettings } from './settings';
import { memberNo, fillTemplate, pts } from './format';
import { DAYS_TO_BIRTHDAY_SQL, TODAY_SQL } from './members';
import { sendSms, smsReady } from './sms';

export const DEFAULT_BIRTHDAY_SMS = 'Happy birthday {first_name}! Wishing you a wonderful day from all of us at Branded Gallery Dept.';

export function birthdayText(template, fullName, points = 0) {
  const first = String(fullName || '').trim().split(' ')[0];
  return fillTemplate(template || DEFAULT_BIRTHDAY_SMS, { first_name: first, points: pts(points) });
}

// Sends the birthday SMS for every member whose birthday is today (Sri Lanka time). Feb 29 birthdays fall on
// Feb 28 in other years. Each message is claimed in the messages table before it is sent, so a second run the
// same day, or two runs at once, never text anyone twice.
// Status: SENT when Text.lk accepted it, FAILED when Text.lk refused it (safe to try again), PENDING with an
// error when Text.lk did not answer (it may have gone out, so it is never retried automatically).
// retryFailed: also try the FAILED ones again, for the owner's "Send now" button.
export async function sendBirthdaySms({ userId = null, retryFailed = false } = {}) {
  const s = await getSettings();
  if (s.birthday_sms_on !== 'true') return { skipped: 'Birthday SMS is switched off in Settings.' };
  if (!smsReady()) return { skipped: 'Text.lk is not connected.' };

  const { rows: due } = await q(
    `SELECT m.id, m.full_name, m.phone, m.points_balance, ${TODAY_SQL} AS today FROM members m
     WHERE m.birthday IS NOT NULL AND m.birthday < ${TODAY_SQL} AND ${DAYS_TO_BIRTHDAY_SQL} = 0 AND m.phone LIKE '+947%'
     ORDER BY m.id`
  );
  const result = { due: due.length, sent: 0, failed: 0, unconfirmed: 0, already: 0 };
  const problems = [];
  for (const m of due) {
    const body = birthdayText(s.birthday_sms_text, m.full_name, m.points_balance);
    const { rows: claimed } = await q(
      `INSERT INTO messages (member_id, kind, for_date, phone, body) VALUES ($1, 'BIRTHDAY', $2, $3, $4)
       ON CONFLICT (member_id, for_date) WHERE kind = 'BIRTHDAY' DO UPDATE SET status='PENDING', phone=EXCLUDED.phone, body=EXCLUDED.body, error='', updated_at=now()
         WHERE messages.status = 'FAILED' AND $5::boolean
       RETURNING id`,
      [m.id, m.today, m.phone, body, retryFailed]
    );
    if (!claimed[0]) { result.already++; continue; }
    const r = await sendSms(m.phone, body);
    if (r.ok) {
      result.sent++;
      await q(`UPDATE messages SET status='SENT', provider_ref=$1, updated_at=now() WHERE id=$2`, [r.ref, claimed[0].id]);
    } else {
      if (r.unsure) result.unconfirmed++; else result.failed++;
      problems.push(`${memberNo(m.id)}: ${r.error}`);
      await q(`UPDATE messages SET status=$1, error=$2, updated_at=now() WHERE id=$3`, [r.unsure ? 'PENDING' : 'FAILED', r.error, claimed[0].id]);
    }
  }
  if (result.sent || result.failed || result.unconfirmed) {
    const parts = [`${result.sent} sent`, result.failed && `${result.failed} failed`, result.unconfirmed && `${result.unconfirmed} not confirmed`].filter(Boolean);
    await logActivity(userId, 'sms.birthdays', `${parts.join(', ')}.${problems.length ? ` ${problems.join('; ')}` : ''}`.slice(0, 1000));
  }
  return result;
}
