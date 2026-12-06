'use server';

import bcrypt from 'bcryptjs';
import { redirect } from 'next/navigation';
import { q, tx, logActivity } from '@/lib/db';
import { requireUser } from '@/lib/auth';
import { getSettings, setSettings } from '@/lib/settings';
import { recomputeAll } from '@/lib/tiers';
import { normalizePhone, displayPhone } from '@/lib/format';
import { sendSms, smsNumber, smsReady } from '@/lib/sms';
import { birthdayText, sendBirthdaySms, DEFAULT_BIRTHDAY_SMS } from '@/lib/birthdays';
import { welcomeText, DEFAULT_WELCOME_SMS } from '@/lib/welcome';
import { DEFAULT_POINTS_SMS } from '@/lib/points';

const back = (path, key, msg) => redirect(`${path}?${key}=${encodeURIComponent(msg)}`);
const clean = (v, max = 200) => String(v ?? '').trim().slice(0, max);
const money = (v) => Math.round(Number(String(v ?? '').replace(/[^\d.]/g, '')) || 0);

/* ---------- Tiers ---------- */
export async function saveTier(formData) {
  const user = await requireUser('OWNER');
  const id = formData.get('id') ? Number(formData.get('id')) : null;
  const name = clean(formData.get('name'), 40);
  const minSpend = money(formData.get('min_spend'));
  const benefits = String(formData.get('benefits') || '').trim().slice(0, 2000);
  // Left empty, a tier earns the standard 1 point per Rs 100.
  const rawRate = String(formData.get('points_per_100') ?? '').trim();
  const per100 = rawRate === '' ? 1 : Math.min(money(rawRate), 100);
  if (!name) back('/admin/tiers', 'err', 'Give the tier a name.');
  try {
    if (id) await q('UPDATE tiers SET name=$1, min_spend=$2, benefits=$3, points_per_100=$4 WHERE id=$5', [name, minSpend, benefits, per100, id]);
    else await q('INSERT INTO tiers (name, min_spend, benefits, points_per_100) VALUES ($1,$2,$3,$4)', [name, minSpend, benefits, per100]);
  } catch (e) {
    if (e.code === '23505') back('/admin/tiers', 'err', `A tier called ${name} already exists.`);
    throw e;
  }
  const s = await getSettings();
  const n = await tx((db) => recomputeAll(db, s.founding_tier_id));
  await logActivity(user.id, id ? 'tier.updated' : 'tier.created', `${name} from Rs ${minSpend}, ${per100} points per Rs 100`);
  back('/admin/tiers', 'ok', `${name} saved. ${n} automatic memberships rechecked.`);
}

export async function deleteTier(formData) {
  const user = await requireUser('OWNER');
  const id = Number(formData.get('id'));
  const s = await getSettings();
  if (String(s.founding_tier_id) === String(id)) back('/admin/tiers', 'err', 'This is the founding tier. Choose a different founding tier in Settings first.');
  const { rows } = await q('DELETE FROM tiers WHERE id=$1 RETURNING name', [id]);
  const n = await tx((db) => recomputeAll(db, s.founding_tier_id));
  await logActivity(user.id, 'tier.deleted', rows[0]?.name || String(id));
  back('/admin/tiers', 'ok', `Tier deleted. ${n} automatic memberships rechecked. Members fixed at this tier now have no tier.`);
}

/* ---------- Settings ---------- */
export async function saveSettings(formData) {
  const user = await requireUser('OWNER');
  const start = clean(formData.get('founding_start'), 10);
  const end = clean(formData.get('founding_end'), 10);
  if ((start && !end) || (!start && end)) back('/admin/settings', 'err', 'Set both founding dates, or leave both empty.');
  if (start && end && start > end) back('/admin/settings', 'err', 'The founding window must end after it starts.');
  const before = await getSettings();
  const values = {
    program_name: clean(formData.get('program_name'), 80) || 'Branded Gallery Dept. Members',
    large_purchase_rs: String(money(formData.get('large_purchase_rs')) || 250000),
    founding_start: start,
    founding_end: end,
    founding_tier_id: clean(formData.get('founding_tier_id'), 12),
    welcome_heading: clean(formData.get('welcome_heading'), 40),
    event_line: clean(formData.get('event_line'), 24),
    welcome_text: clean(formData.get('welcome_text'), 160),
    privacy_text: clean(formData.get('privacy_text'), 800),
    birthday_sms_on: formData.get('birthday_sms_on') === 'on' ? 'true' : '',
    birthday_sms_text: clean(formData.get('birthday_sms_text'), 480) || DEFAULT_BIRTHDAY_SMS,
    welcome_sms_on: formData.get('welcome_sms_on') === 'on' ? 'true' : '',
    welcome_sms_text: clean(formData.get('welcome_sms_text'), 480) || DEFAULT_WELCOME_SMS,
    points_min_redeem: String(money(formData.get('points_min_redeem'))),
    points_expiry_months: String(Math.min(money(formData.get('points_expiry_months')), 120)),
    points_sms_on: formData.get('points_sms_on') === 'on' ? 'true' : '',
    points_sms_text: clean(formData.get('points_sms_text'), 480) || DEFAULT_POINTS_SMS,
    pos_shop_name: clean(formData.get('pos_shop_name'), 80) || 'Branded Gallery Dept.',
    pos_address: clean(formData.get('pos_address'), 160),
    pos_phone: clean(formData.get('pos_phone'), 40),
    pos_vat_pct: String(Math.min(Math.max(Number(String(formData.get('pos_vat_pct') ?? '').replace(/[^\d.]/g, '')) || 0, 0), 50)),
    pos_vat_no: clean(formData.get('pos_vat_no'), 40),
    pos_receipt_footer: clean(formData.get('pos_receipt_footer'), 300),
    pos_staff_max_discount_pct: String(Math.min(money(formData.get('pos_staff_max_discount_pct')), 100)),
    pos_allow_negative_stock: formData.get('pos_allow_negative_stock') === 'on' ? 'true' : '',
    pos_quick_sale_enabled: formData.get('pos_quick_sale_enabled') === 'on' ? 'true' : '',
  };
  await setSettings(values);
  let extra = '';
  if (before.founding_tier_id !== values.founding_tier_id) {
    const n = await tx((db) => recomputeAll(db, values.founding_tier_id));
    extra = ` ${n} automatic memberships rechecked.`;
  }
  if ((values.birthday_sms_on || values.welcome_sms_on) && !smsReady()) extra += ' SMS is switched on, but nothing is sent until Text.lk is connected.';
  await logActivity(user.id, 'settings.updated', `founding=${start}..${end} birthday_sms=${values.birthday_sms_on ? 'on' : 'off'} welcome_sms=${values.welcome_sms_on ? 'on' : 'off'}`);
  back('/admin/settings', 'ok', `Settings saved.${extra}`);
}

/* ---------- Birthday SMS ---------- */
// Sends the saved birthday or welcome wording to one number, so the owner can see exactly what members receive.
export async function sendTestSms(formData) {
  const user = await requireUser('OWNER');
  const phone = normalizePhone(formData.get('phone'));
  if (!smsNumber(phone)) back('/admin/settings', 'err', 'Enter a Sri Lankan mobile number for the test, for example 077 123 4567.');
  const s = await getSettings();
  const welcome = formData.get('which') === 'welcome';
  const text = welcome
    ? welcomeText(s.welcome_sms_text, { id: 1, full_name: user.name, tier: null })
    : birthdayText(s.birthday_sms_text, user.name);
  const r = await sendSms(phone, text);
  await logActivity(user.id, 'sms.test', `${welcome ? 'Welcome' : 'Birthday'} to ${displayPhone(phone)}: ${r.ok ? 'sent' : r.error}`);
  if (!r.ok) back('/admin/settings', 'err', `The test SMS was not sent. ${r.error}`);
  back('/admin/settings', 'ok', `Test SMS sent to ${displayPhone(phone)}.`);
}

// Sends today's birthday SMS now instead of waiting for 9:00, and tries again where Text.lk refused one earlier.
export async function sendBirthdaysNow() {
  const user = await requireUser('OWNER');
  const r = await sendBirthdaySms({ userId: user.id, retryFailed: true });
  if (r.skipped) back('/admin/settings', 'err', r.skipped);
  if (r.due === 0) back('/admin/settings', 'ok', 'No member has a birthday today.');
  const trouble = r.failed || r.unconfirmed;
  const parts = [`${r.sent} sent`, r.failed && `${r.failed} failed`, r.unconfirmed && `${r.unconfirmed} not confirmed`, r.already && `${r.already} already handled earlier`].filter(Boolean);
  back('/admin/settings', trouble ? 'err' : 'ok', `Birthday SMS: ${parts.join(', ')}.${trouble ? ' See Activity for the reasons.' : ''}`);
}

/* ---------- Team ---------- */
export async function createUser(formData) {
  const user = await requireUser('OWNER');
  const name = clean(formData.get('name'), 80);
  const email = clean(formData.get('email'), 120).toLowerCase();
  const role = ['OWNER', 'MANAGER'].includes(formData.get('role')) ? formData.get('role') : 'STAFF';
  const password = String(formData.get('password') || '');
  if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) back('/admin/users', 'err', 'Enter a name and a valid email.');
  if (password.length < 10) back('/admin/users', 'err', 'The temporary password must be at least 10 characters.');
  try {
    await q('INSERT INTO users (name, email, password_hash, role) VALUES ($1,$2,$3,$4)', [name, email, await bcrypt.hash(password, 12), role]);
  } catch (e) {
    if (e.code === '23505') back('/admin/users', 'err', 'That email already has an account.');
    throw e;
  }
  await logActivity(user.id, 'user.created', `${email} as ${role}`);
  back('/admin/users', 'ok', `${name} can now sign in. Share the temporary password privately.`);
}

async function ownersLeft(excludingId) {
  const { rows } = await q("SELECT count(*)::int AS n FROM users WHERE role='OWNER' AND active AND id <> $1", [excludingId]);
  return rows[0].n;
}

export async function updateUser(formData) {
  const user = await requireUser('OWNER');
  const id = Number(formData.get('id'));
  const role = ['OWNER', 'MANAGER'].includes(formData.get('role')) ? formData.get('role') : 'STAFF';
  const active = formData.get('active') === 'on';
  if (id === user.id && (!active || role !== 'OWNER')) back('/admin/users', 'err', 'You cannot remove your own owner access.');
  if ((role !== 'OWNER' || !active) && (await ownersLeft(id)) === 0) back('/admin/users', 'err', 'There must always be at least one active owner.');
  await q('UPDATE users SET role=$1, active=$2 WHERE id=$3', [role, active, id]);
  await logActivity(user.id, 'user.updated', `user ${id} role=${role} active=${active}`);
  back('/admin/users', 'ok', 'Team member updated.');
}

export async function resetPassword(formData) {
  const user = await requireUser('OWNER');
  const id = Number(formData.get('id'));
  const password = String(formData.get('password') || '');
  if (password.length < 10) back('/admin/users', 'err', 'The new password must be at least 10 characters.');
  await q('UPDATE users SET password_hash=$1 WHERE id=$2', [await bcrypt.hash(password, 12), id]);
  await logActivity(user.id, 'user.password_reset', `user ${id}`);
  back('/admin/users', 'ok', 'Password reset. Share it privately.');
}

/* ---------- My account ---------- */
export async function changeOwnPassword(formData) {
  const user = await requireUser();
  const current = String(formData.get('current') || '');
  const next = String(formData.get('next') || '');
  const confirm = String(formData.get('confirm') || '');
  const { rows } = await q('SELECT password_hash FROM users WHERE id=$1', [user.id]);
  if (!(await bcrypt.compare(current, rows[0].password_hash))) back('/admin/account', 'err', 'Your current password is incorrect.');
  if (next.length < 10) back('/admin/account', 'err', 'Use at least 10 characters.');
  if (next !== confirm) back('/admin/account', 'err', 'The new passwords do not match.');
  await q('UPDATE users SET password_hash=$1 WHERE id=$2', [await bcrypt.hash(next, 12), user.id]);
  await logActivity(user.id, 'user.password_changed', user.email);
  back('/admin/account', 'ok', 'Password changed.');
}
