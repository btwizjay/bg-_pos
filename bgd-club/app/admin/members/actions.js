'use server';

import { redirect } from 'next/navigation';
import { after } from 'next/server';
import { revalidatePath } from 'next/cache';
import { q, tx, logActivity } from '@/lib/db';
import { requireUser } from '@/lib/auth';
import { getSettings } from '@/lib/settings';
import { recomputeMember } from '@/lib/tiers';
import { memberNo, dayLK, displayPhone, pts } from '@/lib/format';
import { sendSms, smsNumber, smsReady } from '@/lib/sms';
import { repricePurchase, refreshPoints, sendPointsSms } from '@/lib/points';
import { canEditPurchase, refreshSpend, recordPurchase, PurchaseRefused, readMemberFields as readFields, validateMember as validate } from '@/lib/members';

const clean = (v, max = 120) => String(v ?? '').trim().replace(/\s+/g, ' ').slice(0, max);
const back = (path, key, msg) => redirect(`${path}${path.includes('?') ? '&' : '?'}${key}=${encodeURIComponent(msg)}`);

// New members are registered through /register (app/register/actions.js).

export async function updateMember(formData) {
  const user = await requireUser();
  const id = Number(formData.get('id'));
  const path = `/admin/members/${id}`;
  const f = readFields(formData);
  const err = validate(f);
  if (err) back(path, 'err', err);
  try {
    await q(
      `UPDATE members SET full_name=$1, phone=$2, email=$3, birthday=$4, city=$5, marketing_opt_in=$6, notes=$7, updated_at=now() WHERE id=$8`,
      [f.fullName, f.phone, f.email, f.birthday, f.city, f.marketing, f.notes, id]
    );
  } catch (e) {
    if (e.code === '23505') back(path, 'err', 'Another member already uses that mobile number.');
    throw e;
  }
  await logActivity(user.id, 'member.updated', memberNo(id));
  back(path, 'ok', 'Details saved.');
}

export async function setMembership(formData) {
  const user = await requireUser('OWNER');
  const id = Number(formData.get('id'));
  const path = `/admin/members/${id}`;
  const tierChoice = String(formData.get('tier') || 'auto');
  const founding = formData.get('founding') === 'on';
  const s = await getSettings();
  await tx(async (db) => {
    if (tierChoice === 'auto') {
      await db.query('UPDATE members SET founding=$1, tier_locked=FALSE, updated_at=now() WHERE id=$2', [founding, id]);
      await recomputeMember(db, id, s.founding_tier_id);
    } else {
      await db.query('UPDATE members SET founding=$1, tier_locked=TRUE, tier_id=$2, updated_at=now() WHERE id=$3', [founding, Number(tierChoice), id]);
    }
  });
  await logActivity(user.id, 'member.membership', `${memberNo(id)} tier=${tierChoice} founding=${founding}`);
  back(path, 'ok', 'Membership updated.');
}

const readAmount = (formData) => Math.round(Number(String(formData.get('amount') || '').replace(/[^\d.]/g, '')));
const fmt = (n) => `Rs ${n.toLocaleString('en-LK')}`;
// Purchases can be recorded from the member page or from the counter screen; go back to whichever was used.
const purchasePath = (formData, id) => (formData.get('from') === 'counter' ? `/admin/counter?id=${id}` : `/admin/members/${id}`);
class Refused extends Error {}

export async function addPurchase(formData) {
  const user = await requireUser();
  const id = Number(formData.get('id'));
  const path = purchasePath(formData, id);
  const refund = formData.get('kind') === 'refund';
  const amount = readAmount(formData);
  const note = clean(formData.get('note'), 140);
  if (!amount || amount <= 0 || amount > 50000000) back(path, 'err', refund ? 'Enter the refund amount in rupees.' : 'Enter the bill amount in rupees.');
  const s = await getSettings();
  let pid;
  try {
    pid = await tx((db) => recordPurchase(db, { memberId: id, amount, refund, note, userId: user.id, foundingTierId: s.founding_tier_id }));
  } catch (e) {
    if (e instanceof PurchaseRefused) back(path, 'err', e.message);
    throw e;
  }
  await logActivity(user.id, refund ? 'purchase.refunded' : 'purchase.added', `${memberNo(id)} Rs ${amount}${note ? ` (${note})` : ''}`);
  // The member is texted their points once the cashier has moved on.
  if (!refund) after(() => sendPointsSms(pid, user.id));
  const { rows } = await q('SELECT points FROM points_ledger WHERE purchase_id=$1', [pid]);
  const p = rows[0]?.points || 0;
  const pointsNote = p > 0 ? ` ${pts(p)} points earned.` : p < 0 ? ` ${pts(-p)} points taken back.` : '';
  back(path, 'ok', `${refund ? `Refund of ${fmt(amount)} recorded.` : `Purchase of ${fmt(amount)} recorded.`}${pointsNote}`);
}

export async function updatePurchase(formData) {
  const user = await requireUser();
  const id = Number(formData.get('id'));
  const pid = Number(formData.get('pid'));
  const path = `/admin/members/${id}`;
  const amount = readAmount(formData);
  const note = clean(formData.get('note'), 140);
  if (!amount || amount <= 0 || amount > 50000000) back(`${path}?edit=${pid}`, 'err', 'Enter the amount in rupees.');
  const s = await getSettings();
  let before;
  try {
    await tx(async (db) => {
      const { rows } = await db.query('SELECT * FROM purchases WHERE id=$1 AND member_id=$2 FOR UPDATE', [pid, id]);
      before = rows[0];
      if (!before) throw new Refused('That purchase no longer exists.');
      if (!canEditPurchase(user, before)) throw new Refused('Only the owner can correct this entry. Staff can correct their own entries on the day they were recorded.');
      // A refund stays a refund; only its size changes.
      await db.query('UPDATE purchases SET amount=$1, note=$2 WHERE id=$3', [before.amount < 0 ? -amount : amount, note, pid]);
      const { rows: sum } = await db.query('SELECT COALESCE(sum(amount),0)::bigint AS total FROM purchases WHERE member_id=$1', [id]);
      if (sum[0].total < 0) throw new Refused('That would make the refunds larger than everything the member has spent.');
      await repricePurchase(db, { memberId: id, purchaseId: pid, amount });
      await refreshSpend(db, id);
      await recomputeMember(db, id, s.founding_tier_id);
    });
  } catch (e) {
    if (e instanceof Refused) back(path, 'err', e.message);
    throw e;
  }
  await logActivity(user.id, 'purchase.edited', `${memberNo(id)} entry ${pid}: Rs ${Math.abs(before.amount)} to Rs ${amount}`);
  back(path, 'ok', 'Entry corrected.');
}

export async function deletePurchase(formData) {
  const user = await requireUser('OWNER');
  const id = Number(formData.get('id'));
  const pid = Number(formData.get('pid'));
  const path = `/admin/members/${id}`;
  const s = await getSettings();
  let removed;
  await tx(async (db) => {
    const { rows } = await db.query('DELETE FROM purchases WHERE id=$1 AND member_id=$2 RETURNING amount', [pid, id]);
    removed = rows[0];
    if (removed) {
      // Its points went with it (points_ledger cascades).
      await refreshPoints(db, id);
      await refreshSpend(db, id);
      await recomputeMember(db, id, s.founding_tier_id);
    }
  });
  await logActivity(user.id, 'purchase.deleted', `${memberNo(id)} entry ${pid}${removed ? ` Rs ${removed.amount}` : ''}`);
  back(path, 'ok', 'Entry removed.');
}

// Sends one SMS to a member from their page. Used with useActionState, so on a problem the typed message
// stays in the box. Every SMS is kept in messages and in the activity log with who sent it.
export async function sendMemberSms(_prev, formData) {
  const user = await requireUser();
  const id = Number(formData.get('id'));
  const text = String(formData.get('text') || '').trim().slice(0, 480);
  if (!text) return { error: 'Type the message first.' };
  if (!smsReady()) return { error: 'Text.lk is not connected, so SMS cannot be sent yet.', text };
  const { rows } = await q('SELECT id, phone FROM members WHERE id=$1', [id]);
  const m = rows[0];
  if (!m) return { error: 'That member no longer exists.' };
  if (!smsNumber(m.phone)) return { error: 'SMS can only go to Sri Lankan mobile numbers.', text };
  const { rows: added } = await q(
    `INSERT INTO messages (member_id, kind, for_date, phone, body, sent_by) VALUES ($1, 'MANUAL', $2, $3, $4, $5) RETURNING id`,
    [m.id, dayLK(), m.phone, text, user.id]
  );
  const r = await sendSms(m.phone, text);
  await q(`UPDATE messages SET status=$1, provider_ref=$2, error=$3, updated_at=now() WHERE id=$4`,
    [r.ok ? 'SENT' : r.unsure ? 'PENDING' : 'FAILED', r.ok ? r.ref : null, r.ok ? '' : r.error, added[0].id]);
  await logActivity(user.id, 'sms.sent', `${memberNo(m.id)} ${displayPhone(m.phone)}: ${r.ok ? 'sent' : r.error}`);
  revalidatePath(`/admin/members/${m.id}`);
  if (r.ok) return { ok: `SMS sent to ${displayPhone(m.phone)}.` };
  // Text.lk may have sent it without answering, so do not invite an immediate resend.
  if (r.unsure) return { error: `${r.error} Do not send it again until you have checked.` };
  return { error: `The SMS was not sent. ${r.error}`, text };
}

export async function deleteMember(formData) {
  const user = await requireUser('OWNER');
  const id = Number(formData.get('id'));
  if (formData.get('confirm') !== memberNo(id)) back(`/admin/members/${id}`, 'err', `Type ${memberNo(id)} to confirm deletion.`);
  await q('DELETE FROM members WHERE id=$1', [id]);
  await logActivity(user.id, 'member.deleted', memberNo(id));
  back('/admin/members', 'ok', `${memberNo(id)} deleted.`);
}
