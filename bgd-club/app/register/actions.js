'use server';

import { redirect } from 'next/navigation';
import { after } from 'next/server';
import { q, tx, logActivity } from '@/lib/db';
import { requireUser } from '@/lib/auth';
import { getSettings, isFoundingWindow } from '@/lib/settings';
import { memberNo, normalizePhone } from '@/lib/format';
import { readMemberFields, validateMember, insertMember } from '@/lib/members';
import { sendWelcomeSms } from '@/lib/welcome';

// Called while the cashier types a mobile number, so a returning customer is recognised before any typing is wasted.
export async function findMemberByPhone(raw) {
  await requireUser();
  const phone = normalizePhone(raw);
  if (!phone) return null;
  const { rows } = await q('SELECT m.id, m.full_name, t.name AS tier FROM members m LEFT JOIN tiers t ON t.id = m.tier_id WHERE m.phone = $1', [phone]);
  const m = rows[0];
  return m ? { id: m.id, name: m.full_name, memberNo: memberNo(m.id), tier: m.tier } : null;
}

// How the customer agreed, as written to the activity log. Anything else falls back to 'screen'.
const CONSENT_METHODS = {
  screen: 'Consent given by the customer on screen',
  display: 'Consent given by the customer on the customer display',
  cashier: 'Consent confirmed by the cashier after the customer read it on the customer display',
};

// The three-step counter registration. Returns { error, step } to reopen the step that needs fixing.
export async function registerMember(_prev, formData) {
  const user = await requireUser();
  const f = readMemberFields(formData);
  const err = validateMember(f);
  if (err) return { error: err, step: /mobile|name/i.test(err) ? 1 : 2 };
  if (formData.get('consent') !== 'on') return { error: 'The customer needs to agree before they can join.', step: 3 };

  const s = await getSettings();
  // Only owners may override the founding window; everyone else follows the dates in Settings.
  const founding = user.role === 'OWNER' && formData.has('foundingChoice') ? formData.get('founding') === 'on' : isFoundingWindow(s);
  let id;
  try {
    id = await tx((db) => insertMember(db, f, { founding, foundingTierId: s.founding_tier_id }));
  } catch (e) {
    if (e.code === '23505') return { error: 'That mobile number is already registered.', step: 1 };
    throw e;
  }
  const consentHow = CONSENT_METHODS[formData.get('consentMethod')] || CONSENT_METHODS.screen;
  await logActivity(user.id, 'member.created', `${memberNo(id)} ${f.fullName}. ${consentHow}${f.marketing ? ', SMS updates opt in' : ''}.`);
  // The welcome SMS goes once the member card is on screen, so the cashier never waits for Text.lk.
  after(() => sendWelcomeSms(id, user.id));
  redirect(`/register/welcome/${id}`);
}
