'use server';

import { redirect } from 'next/navigation';
import { after } from 'next/server';
import { revalidatePath } from 'next/cache';
import { q, logActivity } from '@/lib/db';
import { requireUser, isManager } from '@/lib/auth';
import { getSettings } from '@/lib/settings';
import { memberNo, displayPhone, normalizePhone, parseMemberNo, rs, pts } from '@/lib/format';
import { memberFilters } from '@/lib/members';
import { requestPointsCode, verifyPointsCode, sendPointsSms } from '@/lib/points';
import { PAY_METHODS } from '@/lib/pos-calc';
import { signForQz } from '@/lib/qz-sign';
import { managerForLogin, signApproval, readApproval } from '@/lib/approval';
import { linkAlternate, UnbrandedRefused } from '@/lib/unbranded';
import {
  PosRefused, findForTill, cleanSku, completeSale, returnSale, openShift, openShiftFor, addCashMove, closeShift, logDrawerOpen, linkBarcode, searchVariants,
} from '@/lib/pos';

const money = (v) => Math.round(Number(String(v ?? '').replace(/[^\d.]/g, '')) || 0);
const clean = (v, max = 140) => String(v ?? '').trim().replace(/\s+/g, ' ').slice(0, max);
const back = (path, key, msg) => redirect(`${path}${path.includes('?') ? '&' : '?'}${key}=${encodeURIComponent(msg)}`);

// The member as the till needs them: who they are, their tier and points.
async function tillMember(id) {
  const { rows } = await q('SELECT m.id, m.full_name, m.phone, m.founding, m.points_balance, m.total_spend, t.name AS tier FROM members m LEFT JOIN tiers t ON t.id = m.tier_id WHERE m.id = $1', [id]);
  const m = rows[0];
  if (!m) return null;
  return {
    id: m.id,
    memberNo: memberNo(m.id),
    name: m.full_name,
    firstName: m.full_name.trim().split(' ')[0],
    phone: displayPhone(m.phone),
    tier: m.tier,
    founding: m.founding,
    points: m.points_balance,
    spend: Number(m.total_spend),
  };
}

// One box for everything the cashier scans or types: an item's barcode or SKU adds it, a member ticket
// (BGD-0012) or a mobile number puts the member on the bill, anything else searches products and members.
export async function tillSearch(raw) {
  await requireUser();
  const text = String(raw || '').trim().slice(0, 80);
  if (!text) return { matches: [], members: [] };
  const found = await findForTill(text);
  if (found.exact) return { exact: found.exact };

  const byNumber = /bgd/i.test(text) ? parseMemberNo(text) : null;
  const phone = normalizePhone(text);
  if (byNumber || phone) {
    const { rows } = await q(byNumber ? 'SELECT id FROM members WHERE id = $1' : 'SELECT id FROM members WHERE phone = $1', [byNumber || phone]);
    if (rows[0]) return { member: await tillMember(rows[0].id) };
    if (byNumber) return { matches: [], members: [], note: `No member ${memberNo(byNumber)}.` };
    return { matches: [], members: [], note: 'No member with that mobile. Register them, then scan their ticket.', registerPhone: text };
  }

  // A single word or code can always be sold as an open SKU, even if the catalogue has never heard of it.
  const openSku = /^\S{2,60}$/.test(text) ? cleanSku(text) : null;
  let members = [];
  if (text.replace(/\W/g, '').length >= 3) {
    const { where, params } = memberFilters({ q: text });
    const { rows } = await q(`SELECT m.id, m.full_name, m.phone, t.name AS tier FROM members m LEFT JOIN tiers t ON t.id = m.tier_id ${where} ORDER BY m.full_name LIMIT 5`, params);
    members = rows.map((r) => ({ id: r.id, memberNo: memberNo(r.id), name: r.full_name, phone: displayPhone(r.phone), tier: r.tier }));
  }
  return { matches: found.matches, members, openSku, note: found.matches.length || members.length || openSku ? '' : `Nothing found for “${text}”.` };
}

export async function tillPickMember(id) {
  await requireUser();
  return tillMember(Number(id));
}

// Points at the till: text the member a code, then check the code they read out. The points are spent with
// the bill when it is completed.
export async function tillSendCode(memberId, points) {
  const user = await requireUser();
  return requestPointsCode({ memberId: Number(memberId), points: Math.round(Number(points) || 0), userId: user.id });
}

export async function tillVerifyCode(codeId, memberId, code) {
  const user = await requireUser();
  return verifyPointsCode({ codeId: Number(codeId), memberId: Number(memberId), code, userId: user.id });
}

// Completes the bill. Returns the result for the "Paid" screen, or { error }.
export async function tillComplete(cart) {
  const user = await requireUser();
  const s = await getSettings();
  let r;
  try {
    r = await completeSale({ user, cart, settings: s, foundingTierId: s.founding_tier_id });
  } catch (e) {
    if (e instanceof PosRefused) return { error: e.message };
    console.error('Sale failed', e);
    return { error: 'The sale could not be saved. Nothing was charged in the console; try again.' };
  }
  const paid = [r.pointsUsed && `${pts(r.pointsUsed)} points`, r.cash && `${rs(r.cash)} cash`].filter(Boolean).join(', ');
  await logActivity(user.id, 'sale.completed', `${r.receiptNo} ${rs(r.total)}${r.memberId ? ` ${memberNo(r.memberId)}` : ''}${paid ? ` (${paid})` : ''}`, 'sale', r.saleId);
  for (const l of (cart?.lines || []).filter((x) => x.quick)) {
    const ok = await readApproval(l.token, 'quick_sale');
    await logActivity(user.id, 'sale.quick_sale', `${r.receiptNo}: ${l.qty} x ${rs(l.price)} (${l.label || 'quick sale'}), approved by ${ok?.approverName || 'a manager'}`, 'sale', r.saleId);
  }
  if (r.purchaseId) after(() => sendPointsSms(r.purchaseId, user.id));
  if (r.memberId) revalidatePath(`/admin/members/${r.memberId}`);
  return { ok: true, ...r, member: r.memberId ? await tillMember(r.memberId) : null };
}

/* ---------- Manager approval at the till ---------- */
// A manager or owner signs in on the cashier's screen for one approval: a quick sale (category, price, qty) or
// linking an old sticker to an unbranded item. Returns { token, approver } or { error }.
export async function tillApprove(req) {
  const user = await requireUser();
  // A manager or owner already signed in at the till approves as themselves.
  const m = !req?.email && isManager(user) ? { id: user.id, name: user.name } : await managerForLogin(req?.email, req?.password);
  if (!m) {
    await logActivity(user.id, 'approval.refused', `${String(req?.purpose || '')} for ${String(req?.email || '').slice(0, 80)}`);
    return { error: 'That is not a manager login. Check the email and password.' };
  }
  let claims;
  if (req.purpose === 'quick_sale') {
    const s = await getSettings();
    if (s.pos_quick_sale_enabled === '' || s.pos_quick_sale_enabled === 'false') return { error: 'Quick sales are switched off.' };
    const price = Math.round(Number(req.price));
    const qty = Math.max(1, Math.min(Math.floor(Number(req.qty) || 1), 99));
    const { rows } = await q('SELECT name FROM unbranded_categories WHERE id = $1 AND active', [Number(req.categoryId)]);
    if (!rows[0]) return { error: 'Choose a category.' };
    if (!price || price > 999999) return { error: 'Enter the price.' };
    claims = { purpose: 'quick_sale', categoryId: Number(req.categoryId), price, qty, label: `Quick sale · ${rows[0].name}` };
  } else if (req.purpose === 'link_alt') {
    claims = { purpose: 'link_alt', code: clean(req.code, 60).replace(/\s/g, '') };
  } else return { error: 'Nothing to approve.' };
  const token = await signApproval({ ...claims, approverId: m.id, approverName: m.name, cashierId: user.id });
  await logActivity(m.id, 'approval.granted', `${claims.purpose === 'quick_sale' ? `${claims.label} ${rs(claims.price)} x ${claims.qty}` : `link old sticker ${claims.code}`} at the till of ${user.name}`);
  return { ok: true, token, approver: m.name, label: claims.label, price: claims.price, qty: claims.qty };
}

// Learn-on-scan at the till: link an unknown sticker to an unbranded item. Managers directly; a cashier with a
// manager's approval for that code.
export async function tillLinkUnbranded(variantId, code, token) {
  const user = await requireUser();
  let approver = isManager(user) ? user.name : null;
  if (!approver) {
    const ok = await readApproval(token, 'link_alt');
    if (!ok || ok.code !== String(code || '').trim().replace(/\s/g, '')) return { error: 'A manager has to approve linking this sticker.', needApproval: true };
    approver = ok.approverName;
  }
  try {
    const r = await linkAlternate({ variantId, code, userId: user.id });
    await logActivity(user.id, 'unbranded.barcode_linked', `${String(code).trim()} -> ${r.sku} at the till (approved by ${approver})`, 'variant', r.variantId);
    const found = await findForTill(String(code).trim());
    return { ok: true, variant: found.exact };
  } catch (e) {
    if (e instanceof UnbrandedRefused) return { error: e.message };
    throw e;
  }
}

/* ---------- Suggestions while typing ---------- */
// Items that match what is typed so far in the scan box, for the list under it. Never adds anything.
export async function tillSuggest(raw) {
  await requireUser();
  const text = String(raw || '').trim().slice(0, 80);
  if (text.length < 2) return { matches: [] };
  return { matches: await searchVariants(text, 8) };
}

/* ---------- Linking a tag's barcode ---------- */
// A tag the catalogue does not know: the cashier finds the item once and its barcode is saved on it.
export async function tillLinkBarcode(variantId, code) {
  const user = await requireUser();
  try {
    const v = await linkBarcode({ variantId, code, userId: user.id });
    await logActivity(user.id, 'product.barcode_linked', `${v.label}: barcode ${String(code).trim()}`);
    return { ok: true, variant: v };
  } catch (e) {
    if (e instanceof PosRefused) return { error: e.message };
    throw e;
  }
}

/* ---------- Returns ---------- */
export async function tillReturn(payload) {
  const user = await requireUser();
  const s = await getSettings();
  try {
    const r = await returnSale({
      user,
      saleId: Number(payload?.saleId),
      items: payload?.items,
      method: payload?.method,
      reference: clean(payload?.reference, 60),
      terminalId: payload?.terminalId,
      note: clean(payload?.note),
      foundingTierId: s.founding_tier_id,
    });
    await logActivity(user.id, 'sale.returned', `${r.receiptNo} ${rs(r.refund)} (${PAY_METHODS[payload.method]} ${rs(r.moneyBack)}${r.pointsBack ? `, ${pts(r.pointsBack)} points back` : ''})`);
    if (r.memberId) revalidatePath(`/admin/members/${r.memberId}`);
    return { ok: true, ...r };
  } catch (e) {
    if (e instanceof PosRefused) return { error: e.message };
    console.error('Return failed', e);
    return { error: 'The return could not be saved. Try again.' };
  }
}

/* ---------- Cash drawer ---------- */
// Signs a QZ Tray request for the till's drawer signal. Only for signed-in staff, and only QZ's own short
// request strings.
export async function tillQzSign(toSign) {
  await requireUser();
  const text = String(toSign ?? '');
  if (!text || text.length > 20000) return '';
  return signForQz(text);
}

// "Open drawer" without a sale: logged with who and why, then the till prints the drawer-kick page.
export async function tillOpenDrawer(reason) {
  const user = await requireUser();
  const why = clean(reason, 120);
  if (!why) return { error: 'Say why the drawer is being opened, for example change for a customer.' };
  try {
    const shiftId = await logDrawerOpen({ userId: user.id, reason: why });
    await logActivity(user.id, 'shift.drawer_opened', `Shift ${shiftId}: ${why}`);
    return { ok: true };
  } catch (e) {
    if (e instanceof PosRefused) return { error: e.message };
    throw e;
  }
}

/* ---------- Shifts ---------- */
export async function startShift(formData) {
  const user = await requireUser();
  const float = money(formData.get('float'));
  if (float > 10000000) back('/pos', 'err', 'Check the opening float.');
  try {
    const shift = await openShift({ userId: user.id, float });
    await logActivity(user.id, 'shift.opened', `Shift ${shift.id}, float ${rs(float)}`);
  } catch (e) {
    if (e instanceof PosRefused) back('/pos', 'err', e.message);
    throw e;
  }
  redirect('/pos');
}

export async function recordCashMove(formData) {
  const user = await requireUser();
  const shift = await openShiftFor(user.id);
  if (!shift) back('/pos/shift', 'err', 'Open your shift first.');
  const amount = money(formData.get('amount'));
  const out = formData.get('direction') === 'out';
  const reason = clean(formData.get('reason'), 120);
  if (!amount || amount > 10000000) back('/pos/shift', 'err', 'Enter the amount.');
  if (!reason) back('/pos/shift', 'err', 'Give a reason, so the drawer count explains it.');
  await addCashMove({ shiftId: shift.id, amount: out ? -amount : amount, reason, userId: user.id });
  await logActivity(user.id, out ? 'shift.cash_out' : 'shift.cash_in', `Shift ${shift.id} ${rs(amount)}: ${reason}`);
  back('/pos/shift', 'ok', `${out ? 'Paid out' : 'Paid in'} ${rs(amount)}.`);
}

export async function endShift(formData) {
  const user = await requireUser();
  const shift = await openShiftFor(user.id);
  if (!shift) back('/pos/shift', 'err', 'You have no shift open.');
  const raw = String(formData.get('counted') ?? '').trim();
  if (raw === '') back('/pos/shift', 'err', 'Count the cash in the drawer and enter it.');
  const counted = money(raw);
  let r;
  try {
    r = await closeShift({ shiftId: shift.id, userId: user.id, counted, note: clean(formData.get('note'), 300) });
  } catch (e) {
    if (e instanceof PosRefused) back('/pos/shift', 'err', e.message);
    throw e;
  }
  const diff = r.difference === 0 ? 'balanced' : r.difference > 0 ? `${rs(r.difference)} over` : `${rs(-r.difference)} short`;
  await logActivity(user.id, 'shift.closed', `Shift ${shift.id}: expected ${rs(r.expected)}, counted ${rs(counted)}, ${diff}`);
  redirect(`/pos/shift/${shift.id}?closed=1`);
}
