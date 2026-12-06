import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { q } from './db';
import { SESSION_COOKIE, SESSION_HOURS, signSession, verifySession } from './session';

const secureCookie = () =>
  process.env.COOKIE_SECURE ? process.env.COOKIE_SECURE === 'true' : process.env.NODE_ENV === 'production';

export async function createSession(user) {
  const token = await signSession({ uid: user.id, role: user.role });
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: secureCookie(),
    path: '/',
    maxAge: SESSION_HOURS * 3600,
  });
}

export async function destroySession() {
  (await cookies()).delete(SESSION_COOKIE);
}

export async function getUser() {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const payload = await verifySession(token);
  if (!payload) return null;
  const { rows } = await q('SELECT id, name, email, role, active FROM users WHERE id = $1', [payload.uid]);
  const user = rows[0];
  if (!user || !user.active) return null;
  return user;
}

// Where to go after signing in. Only paths on this site, so a crafted link cannot send staff elsewhere.
export function safeNext(value) {
  const next = String(value || '');
  return /^\/(?![/\\])/.test(next) ? next : '/admin';
}

// Roles, from most to least: OWNER (everything), MANAGER (unbranded items, stock intake, barcode links,
// approvals), STAFF (the till).
export const isManager = (user) => user?.role === 'OWNER' || user?.role === 'MANAGER';

// role: undefined for any signed-in user, 'MANAGER' for managers and owners, 'OWNER' for owner-only pages.
export async function requireUser(role) {
  const user = await getUser();
  if (!user) redirect('/admin/login');
  if (role === 'OWNER' && user.role !== 'OWNER') redirect('/admin?err=Only+the+owner+can+do+that');
  if (role === 'MANAGER' && !isManager(user)) redirect('/admin?err=Only+a+manager+can+do+that');
  return user;
}
