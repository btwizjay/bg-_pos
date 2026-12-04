'use server';

import { redirect } from 'next/navigation';
import { after } from 'next/server';
import { sendPointsSms } from '@/lib/points';
import { q, tx, logActivity } from '@/lib/db';
import { requireUser } from '@/lib/auth';
import { getSettings } from '@/lib/settings';
import { memberNo, displayPhone, normalizePhone, parseMemberNo } from '@/lib/format';
import { memberFilters, recordPurchase, PurchaseRefused } from '@/lib/members';

// Step 1 of a returning member's visit: matches for what the cashier typed or scanned, best first.
// An exact member number or mobile number comes back as `exact`, so a scanned ticket can go straight on.
export async function searchMembers(raw) {
  await requireUser();
  const text = String(raw || '').trim().slice(0, 40);
  if (text.replace(/\W/g, '').length < 3) return { matches: [], exact: null };
  const { where, params } = memberFilters({ q: text });
  const { rows } = await q(
    `SELECT m.id, m.full_name, m.phone, m.founding, t.name AS tier FROM members m LEFT JOIN tiers t ON t.id = m.tier_id
     ${where} ORDER BY m.created_at DESC LIMIT 8`,
    params
  );
  const matches = rows.map((r) => ({ id: r.id, memberNo: memberNo(r.id), name: r.full_name, phone: displayPhone(r.phone), tier: r.tier, founding: r.founding }));
  const byNumber = parseMemberNo(text);
  const phone = normalizePhone(text);
  const exactRow = rows.find((r) => (/bgd/i.test(text) && r.id === byNumber) || (phone && r.phone === phone));
  return { matches, exact: exactRow ? exactRow.id : matches.length === 1 ? matches[0].id : null };
}

// Step 2: record the bill (or a refund), then show the result in step 3.
export async function recordVisit(_prev, formData) {
  const user = await requireUser();
  const id = Number(formData.get('id'));
  const refund = formData.get('kind') === 'refund';
  const amount = Math.round(Number(String(formData.get('amount') || '').replace(/[^\d.]/g, '')));
  const note = String(formData.get('note') || '').trim().replace(/\s+/g, ' ').slice(0, 140);
  if (!amount || amount <= 0 || amount > 50000000) return { error: refund ? 'Enter the refund amount in rupees.' : 'Enter the bill amount in rupees.' };
  const s = await getSettings();
  let pid;
  try {
    pid = await tx((db) => recordPurchase(db, { memberId: id, amount, refund, note, userId: user.id, foundingTierId: s.founding_tier_id }));
  } catch (e) {
    if (e instanceof PurchaseRefused) return { error: e.message };
    throw e;
  }
  await logActivity(user.id, refund ? 'purchase.refunded' : 'purchase.added', `${memberNo(id)} Rs ${amount}${note ? ` (${note})` : ''}`);
  // The member is texted their points once the "All done" screen is up.
  if (!refund) after(() => sendPointsSms(pid, user.id));
  redirect(`/visit/${id}/done?pid=${pid}`);
}
