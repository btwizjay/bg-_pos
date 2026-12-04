'use server';

import bcrypt from 'bcryptjs';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { q, logActivity } from '@/lib/db';
import { createSession, destroySession, safeNext } from '@/lib/auth';
import { allow } from '@/lib/rate-limit';

export async function login(_prev, formData) {
  const email = String(formData.get('email') || '').trim().toLowerCase();
  const password = String(formData.get('password') || '');
  const h = await headers();
  const ip = (h.get('x-forwarded-for') || '').split(',')[0].trim() || 'local';
  if (!allow(`login:${ip}`, 10, 15 * 60 * 1000)) return { error: 'Too many attempts. Please wait 15 minutes and try again.' };

  const { rows } = await q('SELECT id, name, role, password_hash, active FROM users WHERE email = $1', [email]);
  const user = rows[0];
  const valid = user && user.active && (await bcrypt.compare(password, user.password_hash));
  if (!valid) return { error: 'Email or password is incorrect.', email };

  await createSession(user);
  await logActivity(user.id, 'user.login', user.name);
  redirect(safeNext(formData.get('next')));
}

export async function logout() {
  await destroySession();
  redirect('/admin/login');
}
