'use server';

import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { q, logActivity } from '@/lib/db';
import { requireUser } from '@/lib/auth';
import { pts } from '@/lib/format';
import { countAudience, createBroadcast, sendBroadcastBatch, stopBroadcast } from '@/lib/broadcasts';
import { getEvent } from '@/lib/events';

// The words for who a broadcast went to, kept with the broadcast for its history.
async function audienceLabel(sp) {
  const parts = ['Opted in to SMS updates'];
  if (sp.event) {
    const { rows } = await q('SELECT name FROM events WHERE id = $1', [Number(sp.event)]);
    parts.unshift(`Invitation to ${rows[0]?.name || 'an event'}`);
  }
  if (sp.tier) {
    const { rows } = await q('SELECT name FROM tiers WHERE id = $1', [Number(sp.tier) || 0]);
    parts.push(`${rows[0]?.name || 'unknown'} tier`);
  }
  if (sp.founding === 'yes') parts.push('founding members');
  if (sp.founding === 'no') parts.push('not founding');
  return parts.join(', ');
}

// Owner only. The owner types the number of recipients to confirm, so a broadcast is never sent by accident.
export async function createBroadcastAction(formData) {
  const user = await requireUser('OWNER');
  const sp = { tier: String(formData.get('tier') || ''), founding: String(formData.get('founding') || ''), event: String(formData.get('event') || '') };
  const qs = new URLSearchParams(Object.entries(sp).filter(([, v]) => v)).toString();
  const back = (msg) => redirect(`/admin/broadcasts?${qs ? `${qs}&` : ''}err=${encodeURIComponent(msg)}`);
  const body = String(formData.get('body') || '').trim().slice(0, 480);
  if (body.length < 5) back('Write the message first.');
  if (sp.event) {
    if (!(await getEvent(sp.event))) back('That event no longer exists.');
    if (!body.includes('{link}')) back('Put {link} in the message. It becomes each member’s personal invitation link.');
  }
  const count = await countAudience(sp);
  if (Number(String(formData.get('confirm') || '').replace(/\D/g, '')) !== count) back(`Type ${count} to confirm the number of members this goes to.`);
  const r = await createBroadcast({ body, sp, audienceLabel: await audienceLabel(sp), userId: user.id });
  if (r.error) back(r.error);
  await logActivity(user.id, 'broadcast.created', `Broadcast ${r.id} to ${pts(r.recipients)} members, ${pts(r.credits)} SMS credits: ${body.slice(0, 120)}`);
  redirect(`/admin/broadcasts/${r.id}`);
}

// Called again and again by the broadcast page while it is open.
export async function sendBatchAction(id) {
  await requireUser('OWNER');
  const r = await sendBroadcastBatch(Number(id));
  revalidatePath('/admin/broadcasts');
  return r;
}

export async function stopBroadcastAction(formData) {
  const user = await requireUser('OWNER');
  const id = Number(formData.get('id'));
  await stopBroadcast(id, user.id);
  redirect(`/admin/broadcasts/${id}?ok=${encodeURIComponent('Broadcast stopped. Nothing more will be sent.')}`);
}
