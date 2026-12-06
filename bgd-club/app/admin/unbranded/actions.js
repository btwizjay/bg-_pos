'use server';

import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { q, tx, logActivity } from '@/lib/db';
import { requireUser } from '@/lib/auth';
import { rs } from '@/lib/format';
import {
  UnbrandedRefused, saveCategory, createStyle, updateStyle, duplicateStyle, intake, linkAlternate, removeAlternate,
} from '@/lib/unbranded';

const back = (path, key, msg) => redirect(`${path}${path.includes('?') ? '&' : '?'}${key}=${encodeURIComponent(msg)}`);

// Stock intake: an existing style (productId) or a new one (style), and the size x colour grid (cells).
// A new style is removed again if the intake is refused, so nothing half-made is left behind.
export async function intakeAction(payload) {
  const user = await requireUser('MANAGER');
  let productId = Number(payload?.productId) || null;
  let made = null;
  try {
    if (!productId) {
      made = await tx((db) => createStyle(db, payload?.style || {}, user.id));
      productId = made.id;
      await logActivity(user.id, 'unbranded.style_created', `Style ${made.styleNo}: ${payload.style.name}, ${rs(payload.style.price)}`, 'product', productId);
    }
    const r = await intake({ productId, cells: payload?.cells, userId: user.id, altCode: payload?.altCode || '' });
    await logActivity(user.id, 'unbranded.intake', `${r.name} (style ${r.styleNo}): ${r.units} pcs in ${r.lines.length} sizes/colours, ${r.created} new`, 'product', productId);
    if (payload?.altCode) await logActivity(user.id, 'unbranded.barcode_linked', `${payload.altCode} -> ${r.lines[0].sku} (at intake)`, 'variant', r.lines[0].variantId);
    revalidatePath('/admin/unbranded');
    return { ok: true, productId, ...r };
  } catch (e) {
    if (made) await q("DELETE FROM products p WHERE p.id = $1 AND NOT EXISTS (SELECT 1 FROM product_variants v WHERE v.product_id = p.id)", [made.id]);
    if (e instanceof UnbrandedRefused) return { error: e.message };
    console.error('Intake failed', e);
    return { error: 'The intake could not be saved. Try again.' };
  }
}

export async function duplicateStyleAction(formData) {
  const user = await requireUser('MANAGER');
  const id = Number(formData.get('id'));
  let d;
  try {
    d = await duplicateStyle(id, user.id);
  } catch (e) {
    if (e instanceof UnbrandedRefused) back(`/admin/products/${id}`, 'err', e.message);
    throw e;
  }
  await logActivity(user.id, 'unbranded.style_duplicated', `Style ${d.styleNo} copied from product ${id}`, 'product', d.id);
  const qs = new URLSearchParams({ style: String(d.id) });
  if (d.sizes.length) qs.set('sizes', d.sizes.join(','));
  if (d.colours.length) qs.set('colours', d.colours.join(','));
  redirect(`/admin/unbranded/intake?${qs}`);
}

export async function saveCategoryAction(formData) {
  const user = await requireUser('OWNER');
  const id = Number(formData.get('id')) || null;
  try {
    const c = await saveCategory({ id, name: formData.get('name'), code: formData.get('code'), active: id ? formData.get('active') === 'on' : true, sortOrder: Number(formData.get('sort_order')) || 0 });
    await logActivity(user.id, id ? 'unbranded.category_updated' : 'unbranded.category_created', `${c.name} (${c.code})`, 'category', id);
  } catch (e) {
    if (e instanceof UnbrandedRefused) back('/admin/unbranded/categories', 'err', e.message);
    throw e;
  }
  back('/admin/unbranded/categories', 'ok', 'Category saved.');
}

// Owner: name, category, floor, prices and photo of a style. Price changes are written to the audit trail.
export async function updateStyleAction(formData) {
  const user = await requireUser('OWNER');
  const id = Number(formData.get('id'));
  const path = `/admin/products/${id}`;
  const { rows } = await q("SELECT name, price, cost FROM products WHERE id = $1 AND kind = 'UNBRANDED'", [id]);
  if (!rows[0]) back(path, 'err', 'That style could not be found.');
  const photo = formData.get('remove_photo') === 'on' ? null : (String(formData.get('photo') || '') || undefined);
  const input = { name: formData.get('name'), categoryId: formData.get('category_id'), floor: formData.get('floor'), price: formData.get('price'), cost: formData.get('cost'), photo };
  try {
    await tx((db) => updateStyle(db, id, input));
  } catch (e) {
    if (e instanceof UnbrandedRefused) back(path, 'err', e.message);
    throw e;
  }
  await q('UPDATE products SET active = $1 WHERE id = $2', [formData.get('active') === 'on', id]);
  const { rows: now } = await q('SELECT price, cost FROM products WHERE id = $1', [id]);
  const changes = [];
  if (Number(now[0].price) !== Number(rows[0].price)) changes.push(`price ${rs(rows[0].price)} -> ${rs(now[0].price)}`);
  if (Number(now[0].cost) !== Number(rows[0].cost)) changes.push(`cost ${rs(rows[0].cost)} -> ${rs(now[0].cost)}`);
  await logActivity(user.id, changes.length ? 'unbranded.price_changed' : 'unbranded.style_updated', `${rows[0].name}${changes.length ? `: ${changes.join(', ')}` : ''}`, 'product', id);
  back(path, 'ok', 'Style saved.');
}

export async function linkAlternateAction(formData) {
  const user = await requireUser('MANAGER');
  const productId = Number(formData.get('product_id'));
  const path = `/admin/products/${productId}`;
  let r;
  try {
    r = await linkAlternate({ variantId: formData.get('variant_id'), code: formData.get('code'), userId: user.id });
  } catch (e) {
    if (e instanceof UnbrandedRefused) back(path, 'err', e.message);
    throw e;
  }
  await logActivity(user.id, 'unbranded.barcode_linked', `${String(formData.get('code')).trim()} -> ${r.sku}`, 'variant', r.variantId);
  back(path, 'ok', `Old sticker linked to ${r.sku}. It scans from now on.`);
}

export async function removeAlternateAction(formData) {
  const user = await requireUser('OWNER');
  const productId = Number(formData.get('product_id'));
  const r = await removeAlternate({ barcodeId: formData.get('barcode_id') });
  if (r) await logActivity(user.id, 'unbranded.barcode_unlinked', `${r.code} removed`, 'variant', r.variant_id);
  back(`/admin/products/${productId}`, 'ok', r ? `${r.code} no longer scans as this item.` : 'Nothing to remove.');
}

// Reprint: queue labels for one size/colour.
export async function queueLabelsAction(formData) {
  const user = await requireUser('MANAGER');
  const productId = Number(formData.get('product_id'));
  const variantId = Number(formData.get('variant_id'));
  const qty = Math.min(Math.max(Math.floor(Number(formData.get('qty')) || 0), 1), 500);
  await q('INSERT INTO label_queue (variant_id, qty, created_by) SELECT id, $2, $3 FROM product_variants WHERE id = $1', [variantId, qty, user.id]);
  back(`/admin/products/${productId}`, 'ok', `${qty} ${qty === 1 ? 'label' : 'labels'} added to Labels to print.`);
}

export async function markLabelsPrinted(ids) {
  const user = await requireUser('MANAGER');
  const list = (Array.isArray(ids) ? ids : []).map(Number).filter(Number.isInteger);
  if (!list.length) return { ok: true, n: 0 };
  const { rowCount } = await q('UPDATE label_queue SET printed_at = now() WHERE id = ANY($1) AND printed_at IS NULL', [list]);
  await logActivity(user.id, 'unbranded.labels_printed', `${rowCount} label lines marked printed`);
  return { ok: true, n: rowCount };
}
