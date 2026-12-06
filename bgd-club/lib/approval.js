import bcrypt from 'bcryptjs';
import { SignJWT, jwtVerify } from 'jose';
import { q } from './db';

// Manager approval at the till: a manager or owner signs in with their own email and password on the cashier's
// screen, and the console issues a short-lived signed approval for that one thing (a quick sale, an old sticker
// linked at the till).

// The active manager or owner with this email and password (their normal console login), or null.
// A manager approves on the cashier's screen by signing in there for that one approval; the cashier stays signed in.
export async function managerForLogin(email, password) {
  const e = String(email || '').trim().toLowerCase();
  const pw = String(password || '');
  if (!e || !pw) return null;
  const { rows } = await q("SELECT id, name, role, password_hash FROM users WHERE email = $1 AND active AND role IN ('OWNER','MANAGER')", [e]);
  const u = rows[0];
  if (!u || !(await bcrypt.compare(pw, u.password_hash))) return null;
  return { id: u.id, name: u.name, role: u.role };
}

function approvalKey() {
  const secret = process.env.AUTH_SECRET;
  if (!secret || secret.length < 32) throw new Error('AUTH_SECRET must be set to at least 32 characters.');
  return new TextEncoder().encode(`approval:${secret}`);
}

// A short-lived proof that a manager approved one specific thing (for example a quick sale of Rs 1,500).
export async function signApproval(claims) {
  return new SignJWT(claims).setProtectedHeader({ alg: 'HS256' }).setIssuedAt().setExpirationTime('30m').sign(approvalKey());
}
export async function readApproval(token, purpose) {
  try {
    const { payload } = await jwtVerify(String(token || ''), approvalKey());
    return payload.purpose === purpose ? payload : null;
  } catch {
    return null;
  }
}
