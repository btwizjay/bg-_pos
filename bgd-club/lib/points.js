import crypto from 'node:crypto';
import { q, tx, logActivity } from './db';
import { getSettings } from './settings';
import { memberNo, dayLK, pts, fillTemplate } from './format';
import { sendSms, smsNumber, smsReady } from './sms';

// Points rules (see README, "Points"):
// - A purchase earns the member's tier rate for every full Rs 100: Rs 10,450 at 2 per Rs 100 is 208 points.
//   The tier before the bill sets the rate, so a bill that moves a member up earns the new rate from the next bill.
// - A refund takes points back at the member's average earn rate, and never more than their purchases have earned.
// - 1 point is worth Rs 1 when spent at the counter. Spending needs a code sent to the member's phone.
// - Purchases recorded before points started earn nothing, and refunds of them take nothing back.

export const DEFAULT_POINTS_SMS = 'Thank you for shopping at Branded Gallery Dept., {first_name}! You earned {earned} points. Your balance is {points} points.';
const CODE_MINUTES = 10;
const CODE_TRIES = 5;
const CODES_PER_10_MIN = 3;

export function pointsForBill(amount, per100) {
  return Math.floor(amount / 100) * Math.max(Number(per100) || 0, 0);
}

// Keeps members.points_balance equal to the sum of the member's points history.
export async function refreshPoints(db, memberId) {
  await db.query('UPDATE members SET points_balance = (SELECT COALESCE(sum(points), 0) FROM points_ledger WHERE member_id = $1) WHERE id = $1', [memberId]);
}

// How the member has earned points: the average rate per Rs 100 over purchases that earned points, and the
// points purchases have earned less what refunds already took back. A refund never takes back more than that,
// so refunding a purchase from before points started cannot eat points earned on later bills.
async function earnedSoFar(db, memberId) {
  const { rows } = await db.query(
    `SELECT COALESCE(sum(l.points) FILTER (WHERE l.kind = 'EARN'), 0)::bigint AS earned,
            COALESCE(sum(p.amount) FILTER (WHERE l.kind = 'EARN'), 0)::bigint AS spent,
            COALESCE(sum(l.points) FILTER (WHERE l.kind IN ('EARN','REFUND')), 0)::bigint AS net
     FROM points_ledger l JOIN purchases p ON p.id = l.purchase_id WHERE l.member_id = $1`,
    [memberId]
  );
  const r = rows[0];
  return { rate: r.spent > 0 ? (r.earned * 100) / r.spent : 0, net: Number(r.net), left: Math.max(Number(r.net), 0) };
}

// Adds the points for a purchase (positive amount) or takes them back for a refund (negative amount).
// Called by recordPurchase inside its transaction, after the member row is locked. `per100` is the rate of the
// member's tier before this bill. Returns the points added (negative for a refund).
export async function pointsForPurchase(db, { memberId, purchaseId, amount, per100, userId }) {
  const refund = amount < 0;
  let rate = Math.max(Number(per100) || 0, 0);
  let points = pointsForBill(amount, rate);
  if (refund) {
    const so = await earnedSoFar(db, memberId);
    rate = so.rate;
    points = -Math.min(Math.floor((-amount * rate) / 100), so.left);
  }
  await db.query(
    'INSERT INTO points_ledger (member_id, purchase_id, kind, points, rate, created_by) VALUES ($1,$2,$3,$4,$5,$6)',
    [memberId, purchaseId, refund ? 'REFUND' : 'EARN', points, rate, userId]
  );
  await refreshPoints(db, memberId);
  return points;
}

// After a purchase or refund is corrected, works its points out again with the rate it was first given.
export async function repricePurchase(db, { memberId, purchaseId, amount }) {
  const { rows } = await db.query('SELECT id, kind, rate, points FROM points_ledger WHERE purchase_id = $1', [purchaseId]);
  const row = rows[0];
  if (!row) return; // recorded before points started
  const rate = Number(row.rate) || 0;
  let points = pointsForBill(Math.abs(amount), rate);
  if (row.kind === 'REFUND') {
    // The same cap as a new refund, leaving this refund's own points out of what has been taken back.
    const so = await earnedSoFar(db, memberId);
    points = -Math.min(Math.floor((Math.abs(amount) * rate) / 100), Math.max(so.net - row.points, 0));
  }
  await db.query('UPDATE points_ledger SET points = $1 WHERE id = $2', [points, row.id]);
  await refreshPoints(db, memberId);
}

// The owner adds or removes points by hand, for example as a gesture or to fix a mistake.
export async function adjustPoints({ memberId, points, note, userId }) {
  return tx(async (db) => {
    const { rows } = await db.query('SELECT id FROM members WHERE id = $1 FOR UPDATE', [memberId]);
    if (!rows[0]) return null;
    await db.query("INSERT INTO points_ledger (member_id, kind, points, note, created_by) VALUES ($1,'ADJUST',$2,$3,$4)", [memberId, points, note, userId]);
    await refreshPoints(db, memberId);
    const { rows: after } = await db.query('SELECT points_balance FROM members WHERE id = $1', [memberId]);
    return after[0].points_balance;
  });
}

const hashCode = (memberId, code) =>
  crypto.createHmac('sha256', process.env.AUTH_SECRET || '').update(`${memberId}:${code}`).digest('hex');

// Step 1 of spending points: checks the balance and texts the member a 6-digit code.
// Returns { codeId } or { error }.
export async function requestPointsCode({ memberId, points, userId }) {
  const s = await getSettings();
  const min = Number(s.points_min_redeem) || 0;
  const { rows } = await q('SELECT id, phone, points_balance FROM members WHERE id = $1', [memberId]);
  const m = rows[0];
  if (!m) return { error: 'That member no longer exists.' };
  if (!Number.isInteger(points) || points <= 0) return { error: 'Enter the number of points to use.' };
  if (m.points_balance < min) return { error: `Points can be used once the balance reaches ${pts(min)}. This member has ${pts(m.points_balance)}.` };
  if (points > m.points_balance) return { error: `This member has ${pts(m.points_balance)} points.` };
  if (!smsReady()) return { error: 'Text.lk is not connected, so the code cannot be sent.' };
  if (!smsNumber(m.phone)) return { error: 'Codes can only go to Sri Lankan mobile numbers.' };
  const { rows: recent } = await q("SELECT count(*)::int AS n FROM points_codes WHERE member_id = $1 AND created_at > now() - interval '10 minutes'", [memberId]);
  if (recent[0].n >= CODES_PER_10_MIN) return { error: 'Three codes were sent in the last 10 minutes. Wait a few minutes before sending another.' };

  const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  const { rows: added } = await q(
    `INSERT INTO points_codes (member_id, points, code_hash, expires_at, created_by) VALUES ($1,$2,$3, now() + make_interval(mins => $4), $5) RETURNING id`,
    [memberId, points, hashCode(memberId, code), CODE_MINUTES, userId]
  );
  const text = `Your Branded Gallery Dept. code is ${code} to use ${pts(points)} points (Rs ${pts(points)}). Share it only with our cashier. It expires in ${CODE_MINUTES} minutes.`;
  const r = await sendSms(m.phone, text);
  // The code itself is never stored, only a masked copy of the SMS.
  await q(`INSERT INTO messages (member_id, kind, for_date, phone, body, status, provider_ref, error, sent_by) VALUES ($1,'CODE',$2,$3,$4,$5,$6,$7,$8)`,
    [memberId, dayLK(), m.phone, text.replace(code, '******'), r.ok ? 'SENT' : r.unsure ? 'PENDING' : 'FAILED', r.ok ? r.ref : null, r.ok ? '' : r.error, userId]);
  await logActivity(userId, 'points.code_sent', `${memberNo(memberId)} ${pts(points)} points: ${r.ok ? 'code sent' : r.error}`);
  if (!r.ok && !r.unsure) {
    await q('UPDATE points_codes SET expires_at = now() WHERE id = $1', [added[0].id]);
    return { error: `The code could not be sent. ${r.error}` };
  }
  return { codeId: added[0].id };
}

// Checks a code the member read out against a locked points_codes row. Counts a wrong try.
// Returns null when the code is right, or { error, retry }.
async function checkCode(db, c, memberId, code) {
  if (!c || c.used_at) return { error: 'This code has already been used. Send a new one.' };
  if (new Date(c.expires_at) < new Date()) return { error: 'This code has expired. Send a new one.' };
  if (c.attempts >= CODE_TRIES) return { error: 'Too many wrong codes. Send a new one.' };
  const given = String(code || '').replace(/\D/g, '');
  const ok = given.length === 6 && crypto.timingSafeEqual(Buffer.from(hashCode(memberId, given)), Buffer.from(c.code_hash));
  if (ok) return null;
  await db.query('UPDATE points_codes SET attempts = attempts + 1 WHERE id = $1', [c.id]);
  const left = CODE_TRIES - c.attempts - 1;
  return left > 0 ? { error: `That code is not right. ${left} ${left === 1 ? 'try' : 'tries'} left.`, retry: true } : { error: 'Too many wrong codes. Send a new one.' };
}

// How long a checked code stays good for the bill it was checked for, at the point of sale.
export const VERIFIED_CODE_MINUTES = 30;

// At the point of sale: checks the code but does not spend the points yet. The points are spent with the bill
// (spendVerifiedCode, inside the sale's transaction), so a bill that is never completed spends nothing.
// Returns { points, balance } or { error, retry }.
export async function verifyPointsCode({ codeId, memberId, code, userId }) {
  const result = await tx(async (db) => {
    const { rows } = await db.query('SELECT * FROM points_codes WHERE id = $1 AND member_id = $2 FOR UPDATE', [codeId, memberId]);
    const c = rows[0];
    const problem = await checkCode(db, c, memberId, code);
    if (problem) return problem;
    const { rows: mem } = await db.query('SELECT points_balance FROM members WHERE id = $1', [memberId]);
    if (!mem[0] || mem[0].points_balance < c.points) return { error: `The balance is now ${pts(mem[0]?.points_balance)} points, less than ${pts(c.points)}. Send a new code.` };
    await db.query('UPDATE points_codes SET verified_at = now() WHERE id = $1', [c.id]);
    return { points: c.points, balance: mem[0].points_balance };
  });
  if (result.points) await logActivity(userId, 'points.code_checked', `${memberNo(memberId)} code for ${pts(result.points)} points checked at the till.`);
  return result;
}

// Spends the points of a checked code on a bill. Run inside the sale's tx(). Throws PointsRefused on a problem.
export class PointsRefused extends Error {}
export async function spendVerifiedCode(db, { codeId, memberId, saleId, userId, note }) {
  const { rows } = await db.query('SELECT * FROM points_codes WHERE id = $1 AND member_id = $2 FOR UPDATE', [codeId, memberId]);
  const c = rows[0];
  if (!c || !c.verified_at) throw new PointsRefused('The points code has not been checked. Check it again.');
  if (c.used_at) throw new PointsRefused('This points code has already been used. Send a new one.');
  if (new Date(c.verified_at).getTime() < Date.now() - VERIFIED_CODE_MINUTES * 60000) throw new PointsRefused('The points code was checked too long ago. Send a new one.');
  const { rows: mem } = await db.query('SELECT points_balance FROM members WHERE id = $1 FOR UPDATE', [memberId]);
  if (!mem[0] || mem[0].points_balance < c.points) throw new PointsRefused(`The member now has ${pts(mem[0]?.points_balance)} points, less than ${pts(c.points)}.`);
  await db.query("INSERT INTO points_ledger (member_id, kind, points, note, created_by, sale_id) VALUES ($1,'REDEEM',$2,$3,$4,$5)", [memberId, -c.points, note || `Code ${c.id}`, userId, saleId]);
  await db.query('UPDATE points_codes SET used_at = now() WHERE id = $1', [c.id]);
  await refreshPoints(db, memberId);
  return c.points;
}

// Step 2: the cashier types the code the member reads out. On success the points are spent.
// Returns { points, balance } or { error, retry } (retry: the same code can be tried again).
export async function confirmPointsCode({ codeId, memberId, code, userId }) {
  const result = await tx(async (db) => {
    const { rows } = await db.query('SELECT * FROM points_codes WHERE id = $1 AND member_id = $2 FOR UPDATE', [codeId, memberId]);
    const c = rows[0];
    const problem = await checkCode(db, c, memberId, code);
    if (problem) return problem;
    const { rows: mem } = await db.query('SELECT points_balance FROM members WHERE id = $1 FOR UPDATE', [memberId]);
    if (!mem[0] || mem[0].points_balance < c.points) return { error: `The balance is now ${pts(mem[0]?.points_balance)} points, less than ${pts(c.points)}. Send a new code.` };
    await db.query("INSERT INTO points_ledger (member_id, kind, points, note, created_by) VALUES ($1,'REDEEM',$2,$3,$4)", [memberId, -c.points, `Code ${c.id}`, userId]);
    await db.query('UPDATE points_codes SET used_at = now() WHERE id = $1', [c.id]);
    await refreshPoints(db, memberId);
    return { points: c.points, balance: mem[0].points_balance - c.points };
  });
  if (result.points) await logActivity(userId, 'points.redeemed', `${memberNo(memberId)} used ${pts(result.points)} points (Rs ${pts(result.points)}). Balance ${pts(result.balance)}.`);
  return result;
}

// Texts the member the points a purchase earned and their new balance. Called with after(), once the cashier
// has moved on, so Text.lk never slows the counter. Never throws.
export async function sendPointsSms(purchaseId, userId = null) {
  try {
    const s = await getSettings();
    if (s.points_sms_on !== 'true' || !smsReady()) return;
    const { rows } = await q(
      `SELECT m.id, m.full_name, m.phone, m.points_balance, l.points FROM points_ledger l JOIN members m ON m.id = l.member_id
       WHERE l.purchase_id = $1 AND l.kind = 'EARN' AND l.points > 0`,
      [purchaseId]
    );
    const m = rows[0];
    if (!m || !smsNumber(m.phone)) return;
    const body = fillTemplate(s.points_sms_text || DEFAULT_POINTS_SMS, {
      first_name: m.full_name.trim().split(' ')[0], earned: pts(m.points), points: pts(m.points_balance), member_no: memberNo(m.id),
    });
    const { rows: added } = await q(`INSERT INTO messages (member_id, kind, for_date, phone, body, sent_by) VALUES ($1,'POINTS',$2,$3,$4,$5) RETURNING id`, [m.id, dayLK(), m.phone, body, userId]);
    const r = await sendSms(m.phone, body);
    await q('UPDATE messages SET status=$1, provider_ref=$2, error=$3, updated_at=now() WHERE id=$4',
      [r.ok ? 'SENT' : r.unsure ? 'PENDING' : 'FAILED', r.ok ? r.ref : null, r.ok ? '' : r.error, added[0].id]);
  } catch (e) {
    console.error('Points SMS failed', e);
  }
}

// Daily: points expire after the set number of months with no purchase and no points spent. 0 months means never.
export async function expirePoints() {
  const s = await getSettings();
  const months = Number(s.points_expiry_months) || 0;
  if (months <= 0) return { expired: 0 };
  const { rows } = await q(
    `SELECT m.id, m.points_balance FROM members m
     WHERE m.points_balance > 0 AND GREATEST(m.created_at,
       COALESCE((SELECT max(p.created_at) FROM purchases p WHERE p.member_id = m.id), m.created_at),
       COALESCE((SELECT max(l.created_at) FROM points_ledger l WHERE l.member_id = m.id AND l.kind = 'REDEEM'), m.created_at)
     ) < now() - make_interval(months => $1)`,
    [months]
  );
  let total = 0;
  let members = 0;
  for (const m of rows) {
    await tx(async (db) => {
      const { rows: now } = await db.query('SELECT points_balance FROM members WHERE id = $1 FOR UPDATE', [m.id]);
      if (!now[0] || now[0].points_balance <= 0) return;
      await db.query("INSERT INTO points_ledger (member_id, kind, points, note) VALUES ($1,'EXPIRE',$2,$3)", [m.id, -now[0].points_balance, `No visit in ${months} months`]);
      await refreshPoints(db, m.id);
      total += now[0].points_balance;
      members++;
    });
  }
  if (members) await logActivity(null, 'points.expired', `${pts(total)} points expired for ${members} ${members === 1 ? 'member' : 'members'} with no visit in ${months} months.`);
  return { expired: members, points: total };
}
