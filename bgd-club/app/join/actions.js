'use server';

import { headers } from 'next/headers';
import { after } from 'next/server';
import { q, tx, logActivity } from '@/lib/db';
import { memberNo, normalizePhone } from '@/lib/format';
import { allow } from '@/lib/rate-limit';
import { getSettings, isFoundingWindow } from '@/lib/settings';
import { insertMember, validateMember } from '@/lib/members';
import { sendWelcomeSms } from '@/lib/welcome';
import { inviteMember, inviteUrl } from '@/lib/events';
import { clearPhoneProof, provenPhone, sendJoinCode, setPhoneProof, upcomingEvent, verifyJoinCode } from '@/lib/join';

// Customers joining from the QR code on the Launch Arc invitation cards. Anyone can ask whether a number is a
// member (yes or no, nothing more). A member's name and invitation, and joining, need the SMS code first.

async function ip() {
  return ((await headers()).get('x-forwarded-for') || '').split(',')[0].trim() || 'local';
}

const BAD_NUMBER = 'Enter your mobile number, for example 077 123 4567.';

async function readPhone(raw) {
  const phone = normalizePhone(raw);
  if (!phone) return { error: BAD_NUMBER };
  if (!phone.startsWith('+947')) return { error: 'With an overseas number, please ask our cashier to join.' };
  return { phone };
}

async function findMember(phone) {
  const { rows } = await q('SELECT m.id, m.full_name, t.name AS tier FROM members m LEFT JOIN tiers t ON t.id = m.tier_id WHERE m.phone = $1', [phone]);
  return rows[0] || null;
}

// Step 1. A member: say so (and offer their invitation). Not a member: text the code to join.
export async function checkPhoneAction(raw) {
  if (!allow(`join-check:${await ip()}`, 30)) return { error: 'Too many tries. Please wait a few minutes.' };
  const { phone, error } = await readPhone(raw);
  if (error) return { error };
  const [member, event] = await Promise.all([findMember(phone), upcomingEvent()]);
  if (member) return { member: true, eventName: event ? event.name : '' };
  if (!allow(`join-code:${await ip()}`, 8, 60 * 60 * 1000)) return { error: 'Too many codes from here. Please ask our cashier.' };
  const r = await sendJoinCode(phone);
  return r.error ? { error: r.error } : { member: false, sent: true };
}

// A member asking for their invitation, or a new code.
export async function sendCodeAction(raw) {
  if (!allow(`join-code:${await ip()}`, 8, 60 * 60 * 1000)) return { error: 'Too many codes from here. Please ask our cashier.' };
  const { phone, error } = await readPhone(raw);
  if (error) return { error };
  const r = await sendJoinCode(phone);
  return r.error ? { error: r.error } : { sent: true };
}

// The member's invitation to the next event, made now if they do not have one yet. Null when there is no event.
async function invitationFor(memberId) {
  const event = await upcomingEvent();
  if (!event) return null;
  const token = await inviteMember(event.id, memberId);
  const { rows } = await q('SELECT id FROM invitations WHERE token = $1', [token]);
  return { id: rows[0].id, url: inviteUrl(token), path: `/i/${token}` };
}

const memberCard = (m) => ({ firstName: String(m.full_name).trim().split(/\s+/)[0], memberNo: memberNo(m.id), tier: m.tier || '' });

// Step 2. The right code: a member goes to their invitation; anyone else fills in their details.
export async function verifyCodeAction(raw, code) {
  if (!allow(`join-verify:${await ip()}`, 20)) return { error: 'Too many tries. Please wait a few minutes.' };
  const { phone, error } = await readPhone(raw);
  if (error) return { error };
  const r = await verifyJoinCode(phone, code);
  if (r.error) return { error: r.error };
  const member = await findMember(phone);
  if (member) {
    const inv = await invitationFor(member.id);
    return inv ? { go: inv.path } : { welcome: { ...memberCard(member), already: true } };
  }
  await setPhoneProof(phone);
  return { details: true };
}

// Step 3. Joining. The mobile comes from the signed cookie set by the right code, never from the form.
export async function joinAction(formData) {
  const phone = await provenPhone();
  if (!phone) return { error: 'Your code has expired. Please start again.', restart: true };
  const f = {
    fullName: String(formData.get('fullName') || '').trim().replace(/\s+/g, ' ').slice(0, 80),
    phone,
    email: null,
    birthday: String(formData.get('birthday') || '').trim().slice(0, 10) || null,
    city: null,
    marketing: formData.get('marketing') === 'on',
    notes: '',
  };
  const problem = validateMember(f);
  if (problem) return { error: problem.replace('Enter the full name.', 'Enter your full name.').replace('Check the birthday.', 'Check your birthday.') };
  if (formData.get('consent') !== 'on') return { error: 'Tick “I agree to join” to become a member.' };

  const s = await getSettings();
  let id;
  try {
    id = await tx((db) => insertMember(db, f, { founding: isFoundingWindow(s), foundingTierId: s.founding_tier_id, source: 'QR' }));
  } catch (e) {
    if (e.code !== '23505') throw e;
    // Joined a moment ago (two taps, or two phones): treat it as their membership.
    const m = await findMember(phone);
    await clearPhoneProof();
    const inv = m ? await invitationFor(m.id) : null;
    return inv ? { go: inv.path } : { welcome: { ...memberCard(m), already: true } };
  }
  await clearPhoneProof();
  await logActivity(null, 'member.created', `${memberNo(id)} ${f.fullName}. Joined by themselves from the QR code, mobile confirmed by SMS code. Consent given by the customer on their phone${f.marketing ? ', SMS updates opt in' : ''}.`);
  const inv = await invitationFor(id);
  // The welcome SMS (with their invitation link) goes after the page has moved on.
  after(() => sendWelcomeSms(id, null, inv ? { id: inv.id, url: inv.url } : null));
  if (inv) return { go: inv.path };
  const { rows } = await q('SELECT m.id, m.full_name, t.name AS tier FROM members m LEFT JOIN tiers t ON t.id = m.tier_id WHERE m.id = $1', [id]);
  return { welcome: memberCard(rows[0]) };
}
