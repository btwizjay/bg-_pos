import { q, tx, logActivity } from './db';
import { dayLK, pts, fillTemplate, smsParts, TZ } from './format';
import { sendSms, smsReady } from './sms';
import { ensureInvitations, inviteUrl, markInvitationsSent } from './events';

// Broadcasts: one SMS, for a drop or an event, to every member who agreed to SMS updates and matches the
// chosen filters. Each recipient becomes a messages row (QUEUED, then SENT or FAILED, or PENDING with an error
// when Text.lk did not answer), so a broadcast resumes where it stopped and nobody is texted twice.

export const DEFAULT_BROADCAST = 'Hi {first_name}, new arrivals have just landed at Branded Gallery Dept. You have {points} points to use. To stop these SMS, tell our cashier.';
const BATCH = 40;
const AT_ONCE = 5;
// No broadcasts from 21:00 to 08:00 Sri Lanka time. Sending pauses and carries on in the morning.
const QUIET_FROM = 21;
const QUIET_TO = 8;

export function quietHours(now = new Date()) {
  const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', hour12: false }).format(now));
  return hour >= QUIET_FROM || hour < QUIET_TO;
}

// Who a broadcast goes to: opted-in members with a Sri Lankan mobile, narrowed by tier and founding status.
// With an event attached (an invitation), members already sent that invitation are left out, so a second
// invitation broadcast reaches only new members and those it failed for.
export function audienceFilter(sp = {}) {
  const f = {
    tier: String(sp.tier || ''),
    founding: ['yes', 'no'].includes(sp.founding) ? sp.founding : '',
    event: /^\d+$/.test(String(sp.event || '')) ? String(sp.event) : '',
  };
  const where = ['m.marketing_opt_in', "m.phone LIKE '+947%'"];
  const params = [];
  if (f.tier) { params.push(Number(f.tier) || 0); where.push(`m.tier_id = $${params.length}`); }
  if (f.founding === 'yes') where.push('m.founding');
  if (f.founding === 'no') where.push('NOT m.founding');
  if (f.event) {
    params.push(Number(f.event));
    where.push(`NOT EXISTS (SELECT 1 FROM messages g JOIN broadcasts b ON b.id = g.broadcast_id
      WHERE b.event_id = $${params.length} AND g.member_id = m.id AND g.status IN ('QUEUED','PENDING','SENT'))`);
    // Members who got their invitation another way (joining from the card QR) or have already opened it.
    where.push(`NOT EXISTS (SELECT 1 FROM invitations i WHERE i.event_id = $${params.length} AND i.member_id = m.id
      AND (i.sent_at IS NOT NULL OR i.opened_at IS NOT NULL))`);
  }
  return { f, where: `WHERE ${where.join(' AND ')}`, params };
}

export function broadcastText(template, m, link = '') {
  return fillTemplate(template || DEFAULT_BROADCAST, { first_name: String(m.full_name || '').trim().split(' ')[0], points: pts(m.points_balance), link });
}

// How many members a broadcast would reach.
export async function countAudience(sp) {
  const { where, params } = audienceFilter(sp);
  const { rows } = await q(`SELECT count(*)::int AS n FROM members m ${where}`, params);
  return rows[0].n;
}

// Queues the broadcast: one personalised SMS per recipient. Returns { id, recipients, credits } or { error }.
export async function createBroadcast({ body, sp, audienceLabel, userId }) {
  if (!smsReady()) return { error: 'Text.lk is not connected, so nothing can be sent.' };
  const { where, params } = audienceFilter(sp);
  return tx(async (db) => {
    const { rows: members } = await db.query(`SELECT m.id, m.full_name, m.phone, m.points_balance FROM members m ${where} ORDER BY m.id`, params);
    if (members.length === 0) return { error: 'No opted-in members match these filters.' };
    const eventId = sp.event ? Number(sp.event) : null;
    const { rows } = await db.query(
      'INSERT INTO broadcasts (body, audience, recipients, created_by, event_id) VALUES ($1,$2,$3,$4,$5) RETURNING id',
      [body, audienceLabel, members.length, userId, eventId]
    );
    const id = rows[0].id;
    // An invitation: every member gets their own link, filled in for {link}.
    const tokens = eventId ? await ensureInvitations(db, eventId, members.map((m) => m.id)) : {};
    const bodies = members.map((m) => broadcastText(body, m, tokens[m.id] ? inviteUrl(tokens[m.id]) : ''));
    await db.query(
      `INSERT INTO messages (member_id, kind, for_date, phone, body, status, sent_by, broadcast_id)
       SELECT u.member_id, 'BROADCAST', $1, u.phone, u.body, 'QUEUED', $2, $3
       FROM unnest($4::int[], $5::text[], $6::text[]) AS u(member_id, phone, body)`,
      [dayLK(), userId, id, members.map((m) => m.id), members.map((m) => m.phone), bodies]
    );
    const credits = bodies.reduce((sum, b) => sum + smsParts(b).parts, 0);
    return { id, recipients: members.length, credits };
  });
}

// PENDING with no error is an SMS being sent right now; PENDING with an error is one Text.lk did not answer.
export async function broadcastProgress(id) {
  const { rows } = await q(
    `SELECT count(*) FILTER (WHERE status = 'QUEUED')::int AS queued, count(*) FILTER (WHERE status = 'SENT')::int AS sent,
            count(*) FILTER (WHERE status = 'FAILED')::int AS failed,
            count(*) FILTER (WHERE status = 'PENDING' AND error = '')::int AS sending,
            count(*) FILTER (WHERE status = 'PENDING' AND error <> '')::int AS unconfirmed
     FROM messages WHERE broadcast_id = $1`,
    [id]
  );
  return rows[0];
}

// Sends the next batch. The page calls this again and again while it is open; closing it pauses the broadcast,
// and opening it again carries on. Returns the progress, with paused set when nothing could be sent now.
export async function sendBroadcastBatch(id) {
  const { rows: b } = await q('SELECT status FROM broadcasts WHERE id = $1', [id]);
  if (!b[0]) return { error: 'That broadcast no longer exists.' };
  if (b[0].status !== 'SENDING') return { ...(await broadcastProgress(id)), done: true };
  if (quietHours()) return { ...(await broadcastProgress(id)), paused: 'Paused for the night. Sending carries on after 8:00.' };
  if (!smsReady()) return { ...(await broadcastProgress(id)), paused: 'Text.lk is not connected.' };

  // A batch cut off part-way (the page closed or the server stopped) never finished: those may have gone out.
  await q(
    `UPDATE messages SET error = 'Sending was interrupted. Check the Text.lk dashboard.' WHERE broadcast_id = $1
     AND status = 'PENDING' AND error = '' AND updated_at < now() - interval '2 minutes'`,
    [id]
  );
  // Claim a batch, so two open pages never send the same SMS.
  const { rows: batch } = await q(
    `UPDATE messages SET status = 'PENDING', updated_at = now() WHERE id IN (
       SELECT id FROM messages WHERE broadcast_id = $1 AND status = 'QUEUED' ORDER BY id LIMIT ${BATCH} FOR UPDATE SKIP LOCKED
     ) RETURNING id, phone, body`,
    [id]
  );
  for (let i = 0; i < batch.length; i += AT_ONCE) {
    await Promise.all(batch.slice(i, i + AT_ONCE).map(async (m) => {
      const r = await sendSms(m.phone, m.body);
      await q('UPDATE messages SET status=$1, provider_ref=$2, error=$3, updated_at=now() WHERE id=$4',
        [r.ok ? 'SENT' : r.unsure ? 'PENDING' : 'FAILED', r.ok ? r.ref : null, r.ok ? '' : r.error, m.id]);
    }));
  }
  await markInvitationsSent(batch.map((m) => m.id));
  const progress = await broadcastProgress(id);
  // Finished once nothing is waiting and no other open page is still sending its batch.
  if (progress.queued === 0 && progress.sending === 0) {
    const { rowCount } = await q("UPDATE broadcasts SET status = 'DONE', finished_at = now() WHERE id = $1 AND status = 'SENDING'", [id]);
    if (rowCount) await logActivity(null, 'broadcast.done', `Broadcast ${id}: ${progress.sent} sent, ${progress.failed} failed${progress.unconfirmed ? `, ${progress.unconfirmed} not confirmed` : ''}.`);
    return { ...progress, done: true };
  }
  return progress;
}

// Stops a broadcast: anything not yet sent is marked as not sent.
export async function stopBroadcast(id, userId) {
  const { rowCount } = await q("UPDATE broadcasts SET status = 'STOPPED', finished_at = now() WHERE id = $1 AND status = 'SENDING'", [id]);
  if (!rowCount) return;
  await q("UPDATE messages SET status = 'FAILED', error = 'Stopped before sending', updated_at = now() WHERE broadcast_id = $1 AND status = 'QUEUED'", [id]);
  const p = await broadcastProgress(id);
  await logActivity(userId, 'broadcast.stopped', `Broadcast ${id} stopped after ${p.sent} sent.`);
}
