import crypto from 'node:crypto';
import { cookies } from 'next/headers';
import { SignJWT, jwtVerify } from 'jose';
import { q, tx, logActivity } from './db';
import { sendSms, smsNumber, smsReady } from './sms';

// Customers joining by themselves from the QR code on the Launch Arc invitation cards (/join). Before they
// join, or before an existing member sees their invitation, a 6-digit code by SMS proves the mobile is theirs.

const CODE_MINUTES = 10;
const CODE_TRIES = 5;
const PER_10_MIN = 3;
const PER_DAY = 6;
const PROOF_COOKIE = 'bgd_join';
const PROOF_MINUTES = 30;

const hashCode = (phone, code) => crypto.createHmac('sha256', process.env.AUTH_SECRET || '').update(`join:${phone}:${code}`).digest('hex');
const key = () => new TextEncoder().encode(process.env.AUTH_SECRET || '');

// Texts a code to a Sri Lankan mobile. Returns { ok } or { error }.
export async function sendJoinCode(phone) {
  if (!smsReady()) return { error: 'Joining here is not open yet. Please ask our cashier.' };
  if (!smsNumber(phone)) return { error: 'Codes go only to Sri Lankan mobiles. With an overseas number, please ask our cashier.' };
  const { rows: recent } = await q(
    `SELECT count(*) FILTER (WHERE created_at > now() - interval '10 minutes')::int AS ten, count(*)::int AS day
     FROM phone_codes WHERE phone = $1 AND created_at > now() - interval '1 day'`,
    [phone]
  );
  if (recent[0].ten >= PER_10_MIN) return { error: 'We have sent three codes already. Please wait a few minutes and try again.' };
  if (recent[0].day >= PER_DAY) return { error: 'Too many codes today for this number. Please ask our cashier.' };
  const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  const { rows } = await q(
    'INSERT INTO phone_codes (phone, code_hash, expires_at) VALUES ($1, $2, now() + make_interval(mins => $3)) RETURNING id',
    [phone, hashCode(phone, code), CODE_MINUTES]
  );
  const r = await sendSms(phone, `Your Branded Gallery Dept. code is ${code}. It expires in ${CODE_MINUTES} minutes.`);
  if (!r.ok && !r.unsure) {
    await q('UPDATE phone_codes SET expires_at = now() WHERE id = $1', [rows[0].id]);
    await logActivity(null, 'join.code_failed', `Code to ${phone.slice(0, 5)}…${phone.slice(-2)} not sent: ${r.error}`);
    return { error: 'The code could not be sent. Please check the number, or ask our cashier.' };
  }
  return { ok: true };
}

// Checks the code the customer typed. Returns { ok } or { error }.
export async function verifyJoinCode(phone, code) {
  return tx(async (db) => {
    const { rows } = await db.query(
      'SELECT * FROM phone_codes WHERE phone = $1 AND used_at IS NULL AND expires_at > now() ORDER BY created_at DESC LIMIT 1 FOR UPDATE',
      [phone]
    );
    const c = rows[0];
    if (!c) return { error: 'That code has expired. Send a new one.' };
    if (c.attempts >= CODE_TRIES) return { error: 'Too many wrong codes. Send a new one.' };
    const given = String(code || '').replace(/\D/g, '');
    const ok = given.length === 6 && crypto.timingSafeEqual(Buffer.from(hashCode(phone, given)), Buffer.from(c.code_hash));
    if (!ok) {
      await db.query('UPDATE phone_codes SET attempts = attempts + 1 WHERE id = $1', [c.id]);
      const left = CODE_TRIES - c.attempts - 1;
      return { error: left > 0 ? `That code is not right. ${left} ${left === 1 ? 'try' : 'tries'} left.` : 'Too many wrong codes. Send a new one.' };
    }
    await db.query('UPDATE phone_codes SET used_at = now() WHERE id = $1', [c.id]);
    return { ok: true };
  });
}

// After a right code: a short-lived signed cookie that says this browser owns the mobile, so the join form
// can follow without trusting a number sent back from the page.
export async function setPhoneProof(phone) {
  const token = await new SignJWT({ phone, purpose: 'join' }).setProtectedHeader({ alg: 'HS256' }).setIssuedAt().setExpirationTime(`${PROOF_MINUTES}m`).sign(key());
  (await cookies()).set(PROOF_COOKIE, token, {
    httpOnly: true, sameSite: 'lax', path: '/join', maxAge: PROOF_MINUTES * 60,
    secure: process.env.COOKIE_SECURE ? process.env.COOKIE_SECURE === 'true' : process.env.NODE_ENV === 'production',
  });
}

export async function provenPhone() {
  const token = (await cookies()).get(PROOF_COOKIE)?.value;
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, key());
    return payload.purpose === 'join' && typeof payload.phone === 'string' ? payload.phone : null;
  } catch {
    return null;
  }
}

export async function clearPhoneProof() {
  (await cookies()).delete({ name: PROOF_COOKIE, path: '/join' });
}

// The event people joining now are invited to: the next one, or one happening today.
export async function upcomingEvent() {
  const { rows } = await q("SELECT * FROM events WHERE starts_at > now() - interval '18 hours' ORDER BY starts_at LIMIT 1");
  return rows[0] || null;
}
