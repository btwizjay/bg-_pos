'use server';

import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { q, logActivity } from '@/lib/db';
import { requireUser } from '@/lib/auth';

const back = (key, msg) => redirect(`/admin/payments?${key}=${encodeURIComponent(msg)}`);
const clean = (v, max = 60) => String(v ?? '').trim().replace(/\s+/g, ' ').slice(0, max);

// Owner: add or change a card machine or payment provider the till offers.
export async function saveTerminal(formData) {
  const user = await requireUser('OWNER');
  const id = Number(formData.get('id')) || null;
  const name = clean(formData.get('name'));
  const kind = formData.get('kind') === 'OTHER' ? 'OTHER' : 'CARD';
  const order = Math.min(Math.max(Math.round(Number(formData.get('sort_order')) || 0), 0), 999);
  const active = id ? formData.get('active') === 'on' : true;
  if (!name) back('err', 'Give the machine a name, for example Sampath Bank or MintPay.');
  try {
    if (id) await q('UPDATE pay_terminals SET name = $1, kind = $2, sort_order = $3, active = $4 WHERE id = $5', [name, kind, order, active, id]);
    else await q('INSERT INTO pay_terminals (name, kind, sort_order) VALUES ($1,$2,$3)', [name, kind, order]);
  } catch (e) {
    if (e.code === '23505') back('err', `${name} is already on the list.`);
    throw e;
  }
  await logActivity(user.id, id ? 'terminal.updated' : 'terminal.created', `${name} (${kind === 'CARD' ? 'card machine' : 'provider'})${active ? '' : ', not in use'}`);
  revalidatePath('/pos');
  back('ok', `${name} saved.`);
}
