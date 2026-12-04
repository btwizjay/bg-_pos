'use server';

import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { logActivity } from '@/lib/db';
import { requireUser } from '@/lib/auth';
import { getSettings } from '@/lib/settings';
import { receiptNo } from '@/lib/pos-calc';
import { PosRefused, voidSale } from '@/lib/pos';

const back = (path, key, msg) => redirect(`${path}?${key}=${encodeURIComponent(msg)}`);

// Owner: void a bill or return entered by mistake. The receipt number must be typed to confirm.
export async function voidSaleAction(formData) {
  const user = await requireUser('OWNER');
  const id = Number(formData.get('id'));
  const path = `/admin/sales/${id}`;
  const reason = String(formData.get('reason') || '').trim().replace(/\s+/g, ' ').slice(0, 200);
  const typed = String(formData.get('confirm') || '').trim().toUpperCase();
  const kind = formData.get('kind') === 'RETURN' ? 'RETURN' : 'SALE';
  if (typed !== receiptNo({ id, kind })) back(path, 'err', `Type ${receiptNo({ id, kind })} to confirm.`);
  if (!reason) back(path, 'err', 'Give a reason; it is kept with the bill.');
  const s = await getSettings();
  let r;
  try {
    r = await voidSale({ user, saleId: id, reason, foundingTierId: s.founding_tier_id });
  } catch (e) {
    if (e instanceof PosRefused) back(path, 'err', e.message);
    throw e;
  }
  await logActivity(user.id, 'sale.voided', `${r.receiptNo}${r.memberNo ? ` ${r.memberNo}` : ''}: ${reason}`);
  revalidatePath('/admin/sales');
  back(path, 'ok', `${r.receiptNo} voided. Stock, the member's spend and points are back as they were.`);
}
