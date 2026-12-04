'use server';

import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { logActivity } from '@/lib/db';
import { requireUser } from '@/lib/auth';
import { memberNo, pts } from '@/lib/format';
import { requestPointsCode, confirmPointsCode, adjustPoints } from '@/lib/points';

const refresh = (id) => {
  revalidatePath(`/admin/members/${id}`);
  revalidatePath('/admin/counter');
  revalidatePath(`/visit/${id}`);
};

// Spending points at the counter, in two steps (used with useActionState):
// step "send" texts the member a code; step "confirm" checks the code they read out and spends the points.
export async function spendPoints(prev, formData) {
  const user = await requireUser();
  const id = Number(formData.get('id'));
  if (formData.get('step') === 'confirm') {
    const codeId = Number(formData.get('codeId'));
    const r = await confirmPointsCode({ codeId, memberId: id, code: formData.get('code'), userId: user.id });
    if (r.points) {
      refresh(id);
      return { done: { points: r.points, balance: r.balance } };
    }
    return r.retry ? { codeId, points: prev?.points, error: r.error } : { error: r.error };
  }
  const points = Math.round(Number(String(formData.get('points') || '').replace(/[^\d]/g, '')));
  const r = await requestPointsCode({ memberId: id, points, userId: user.id });
  if (r.error) return { error: r.error, points };
  return { codeId: r.codeId, points };
}

// Owner only: add or take away points by hand, with a reason that is kept in the member's points history.
export async function adjustMemberPoints(formData) {
  const user = await requireUser('OWNER');
  const id = Number(formData.get('id'));
  const path = `/admin/members/${id}`;
  const amount = Math.round(Number(String(formData.get('points') || '').replace(/[^\d]/g, '')));
  const take = formData.get('direction') === 'remove';
  const note = String(formData.get('note') || '').trim().replace(/\s+/g, ' ').slice(0, 140);
  const back = (key, msg) => redirect(`${path}?${key}=${encodeURIComponent(msg)}`);
  if (!amount || amount > 10000000) back('err', 'Enter the number of points.');
  if (!note) back('err', 'Give a reason, so the points history explains the change.');
  const balance = await adjustPoints({ memberId: id, points: take ? -amount : amount, note, userId: user.id });
  if (balance === null) back('err', 'That member no longer exists.');
  await logActivity(user.id, 'points.adjusted', `${memberNo(id)} ${take ? '-' : '+'}${pts(amount)} points (${note}). Balance ${pts(balance)}.`);
  back('ok', `${take ? 'Took away' : 'Added'} ${pts(amount)} points. The balance is now ${pts(balance)}.`);
}
