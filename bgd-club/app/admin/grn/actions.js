'use server';

import { variantIdFromShopCode } from '@/lib/pos-calc';
import { redirect } from 'next/navigation';
import { q, tx, logActivity } from '@/lib/db';
import { requireUser } from '@/lib/auth';
import { GrnRefused, grnNo, readGrnCsv, addLines, postGrn, voidGrn, lkr } from '@/lib/grn';

const clean = (v, max = 160) => String(v ?? '').trim().replace(/\s+/g, ' ').slice(0, max);
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const date = (v) => (DATE.test(String(v || '')) ? String(v) : null);
// "1,676,257.75" -> 1676257.75; empty -> null.
const total = (v) => { const s = String(v ?? '').replace(/[^\d.]/g, ''); return s === '' ? null : Math.round(Number(s) * 100) / 100; };
const back = (path, key, msg) => redirect(`${path}${path.includes('?') ? '&' : '?'}${key}=${encodeURIComponent(msg)}`);

async function draft(id, path) {
  const { rows } = await q('SELECT * FROM grns WHERE id = $1', [id]);
  if (!rows[0]) back('/admin/grn', 'err', 'That GRN no longer exists.');
  if (rows[0].status !== 'DRAFT') back(path, 'err', 'This GRN is posted, so its lines cannot change.');
  return rows[0];
}

/* ---------- Suppliers ---------- */
export async function saveSupplier(formData) {
  const user = await requireUser('OWNER');
  const id = formData.get('id') ? Number(formData.get('id')) : null;
  const f = {
    name: clean(formData.get('name'), 120),
    phone: clean(formData.get('phone'), 40),
    email: clean(formData.get('email'), 120),
    address: clean(formData.get('address'), 300),
    credit: Math.min(Math.max(Math.round(Number(formData.get('credit_days')) || 0), 0), 365),
    notes: String(formData.get('notes') || '').trim().slice(0, 1000),
    active: id ? formData.get('active') === 'on' : true,
  };
  if (!f.name) back('/admin/suppliers', 'err', 'Give the supplier a name.');
  try {
    if (id) await q('UPDATE suppliers SET name=$1, phone=$2, email=$3, address=$4, credit_days=$5, notes=$6, active=$7 WHERE id=$8', [f.name, f.phone, f.email, f.address, f.credit, f.notes, f.active, id]);
    else await q('INSERT INTO suppliers (name, phone, email, address, credit_days, notes) VALUES ($1,$2,$3,$4,$5,$6)', [f.name, f.phone, f.email, f.address, f.credit, f.notes]);
  } catch (e) {
    if (e.code === '23505') back('/admin/suppliers', 'err', `A supplier called ${f.name} already exists.`);
    throw e;
  }
  await logActivity(user.id, id ? 'supplier.updated' : 'supplier.created', f.name);
  back('/admin/suppliers', 'ok', `${f.name} saved.`);
}

/* ---------- GRN header ---------- */
export async function createGrn(formData) {
  const user = await requireUser('OWNER');
  const supplierId = Number(formData.get('supplier_id'));
  const invoiceNo = clean(formData.get('invoice_no'), 80);
  const invoiceDate = date(formData.get('invoice_date'));
  const receivedDate = date(formData.get('received_date'));
  let dueDate = date(formData.get('due_date'));
  const note = clean(formData.get('note'), 500);
  const invoiceTotal = total(formData.get('invoice_total'));
  const path = '/admin/grn/new';
  if (!supplierId) back(path, 'err', 'Choose the supplier.');
  if (!invoiceNo) back(path, 'err', 'Enter the supplier invoice number.');
  if (!receivedDate) back(path, 'err', 'Enter the date the goods arrived.');
  const { rows: sup } = await q('SELECT name, credit_days FROM suppliers WHERE id = $1', [supplierId]);
  if (!sup[0]) back(path, 'err', 'That supplier no longer exists.');
  // With no due date given, the supplier's credit days run from the invoice date.
  if (!dueDate && invoiceDate && sup[0].credit_days > 0) {
    const d = new Date(`${invoiceDate}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + sup[0].credit_days);
    dueDate = d.toISOString().slice(0, 10);
  }
  let id;
  try {
    const { rows } = await q(
      'INSERT INTO grns (supplier_id, invoice_no, invoice_date, received_date, due_date, note, invoice_total, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id',
      [supplierId, invoiceNo, invoiceDate, receivedDate, dueDate, note, invoiceTotal, user.id]
    );
    id = rows[0].id;
  } catch (e) {
    if (e.code === '23505') back(path, 'err', `Invoice ${invoiceNo} from ${sup[0].name} is already entered.`);
    throw e;
  }
  await logActivity(user.id, 'grn.created', `${grnNo(id)} ${sup[0].name} invoice ${invoiceNo}`);
  back(`/admin/grn/${id}`, 'ok', `${grnNo(id)} started. Add the invoice lines: upload a CSV or add them one by one.`);
}

export async function updateGrnHeader(formData) {
  const user = await requireUser('OWNER');
  const id = Number(formData.get('id'));
  const path = `/admin/grn/${id}`;
  const g = await draft(id, path);
  const invoiceNo = clean(formData.get('invoice_no'), 80) || g.invoice_no;
  try {
    await q('UPDATE grns SET invoice_no=$1, invoice_date=$2, received_date=COALESCE($3, received_date), due_date=$4, note=$5, invoice_total=$6 WHERE id=$7',
      [invoiceNo, date(formData.get('invoice_date')), date(formData.get('received_date')), date(formData.get('due_date')), clean(formData.get('note'), 500), total(formData.get('invoice_total')), id]);
  } catch (e) {
    if (e.code === '23505') back(path, 'err', `Invoice ${invoiceNo} from this supplier is already entered.`);
    throw e;
  }
  await logActivity(user.id, 'grn.updated', grnNo(id));
  back(path, 'ok', 'Invoice details saved.');
}

/* ---------- Lines (draft only) ---------- */
export async function uploadLines(formData) {
  const user = await requireUser('OWNER');
  const id = Number(formData.get('id'));
  const path = `/admin/grn/${id}`;
  await draft(id, path);
  const file = formData.get('file');
  if (!file || typeof file === 'string' || file.size === 0) back(path, 'err', 'Choose a CSV file.');
  if (file.size > 5 * 1024 * 1024) back(path, 'err', 'The file is larger than 5 MB.');
  const { lines, problems } = readGrnCsv(await file.text());
  if (lines.length === 0) back(path, 'err', problems[0] || 'No lines found in the file.');
  if (lines.length > 3000) back(path, 'err', 'More than 3,000 lines. Split the file.');
  await tx((db) => addLines(db, id, lines));
  await logActivity(user.id, 'grn.lines_uploaded', `${grnNo(id)} ${lines.length} lines${problems.length ? `, ${problems.length} skipped` : ''}`);
  back(path, problems.length ? 'err' : 'ok', `Added ${lines.length} lines.${problems.length ? ` Skipped: ${problems.slice(0, 5).join(' ')}${problems.length > 5 ? ` and ${problems.length - 5} more.` : ''}` : ''}`);
}

export async function addLine(formData) {
  const user = await requireUser('OWNER');
  const id = Number(formData.get('id'));
  const path = `/admin/grn/${id}`;
  await draft(id, path);
  const code = clean(formData.get('code'), 60).replace(/\s/g, '');
  const invoiced = Math.round(Number(formData.get('invoiced')));
  const recRaw = String(formData.get('received') ?? '').trim();
  const received = recRaw === '' ? invoiced : Math.round(Number(recRaw));
  const cost = Math.round(Number(String(formData.get('cost') || '').replace(/[^\d.]/g, '')) * 100) / 100;
  if (!code) back(path, 'err', 'Scan or type the SKU or barcode.');
  if (!Number.isInteger(invoiced) || invoiced < 0 || !Number.isInteger(received) || received < 0) back(path, 'err', 'Check the quantities.');
  // An item the catalogue knows takes its details from there; a new one needs its name and selling price.
  const { rows } = await q(
    `SELECT v.sku, v.barcode, v.size, v.colour, p.name, p.brand, p.category FROM product_variants v JOIN products p ON p.id = v.product_id
     WHERE lower(v.sku) = lower($1) OR v.barcode = $1 OR v.id = $2 ORDER BY (v.id = $2) LIMIT 1`, [code, variantIdFromShopCode(code) || 0]);
  const known = rows[0];
  const line = known
    ? { name: known.name, brand: known.brand, category: known.category, size: known.size, colour: known.colour, sku: known.sku, barcode: known.barcode || '', price: null }
    : {
      name: clean(formData.get('name')), brand: clean(formData.get('brand'), 60), category: clean(formData.get('category'), 60),
      size: clean(formData.get('size'), 30), colour: clean(formData.get('colour'), 30), sku: code, barcode: clean(formData.get('barcode'), 60).replace(/\s/g, ''),
      price: String(formData.get('price') ?? '').trim() === '' ? null : Math.round(Number(String(formData.get('price')).replace(/[^\d.]/g, ''))),
    };
  if (!known && (!line.name || line.price === null)) back(path, 'err', `${code} is not in the catalogue yet. Enter its name and selling price.`);
  await tx((db) => addLines(db, id, [{ ...line, invoiced, received, cost }]));
  await logActivity(user.id, 'grn.line_added', `${grnNo(id)} ${line.sku} invoiced ${invoiced}, received ${received}`);
  back(path, 'ok', `${line.sku} added${known ? '' : ' (new product, created when the GRN is posted)'}.`);
}

// A line's Remove button: the line id is bound to the button (removeLine.bind(null, lineId)).
export async function removeLine(lineId, formData) {
  const user = await requireUser('OWNER');
  const id = Number(formData.get('id'));
  const path = `/admin/grn/${id}`;
  await draft(id, path);
  const { rows } = await q('DELETE FROM grn_lines WHERE id = $1 AND grn_id = $2 RETURNING sku', [Number(lineId), id]);
  await logActivity(user.id, 'grn.line_removed', `${grnNo(id)} ${rows[0]?.sku || `line ${lineId}`}`);
  back(path, 'ok', rows[0] ? `${rows[0].sku} removed.` : 'That line was already removed.');
}

// Saves every "received" box at once.
export async function saveReceived(formData) {
  const user = await requireUser('OWNER');
  const id = Number(formData.get('id'));
  const path = `/admin/grn/${id}`;
  await draft(id, path);
  let changed = 0;
  for (const [k, v] of formData.entries()) {
    const m = /^recv_(\d+)$/.exec(k);
    if (!m) continue;
    const n = Math.round(Number(v));
    if (!Number.isInteger(n) || n < 0) back(path, 'err', 'Received quantities must be 0 or more.');
    const r = await q('UPDATE grn_lines SET received_qty = $1 WHERE id = $2 AND grn_id = $3 AND received_qty <> $1', [n, Number(m[1]), id]);
    changed += r.rowCount;
  }
  if (changed) await logActivity(user.id, 'grn.received_updated', `${grnNo(id)} ${changed} lines`);
  back(path, 'ok', changed ? `${changed} received ${changed === 1 ? 'quantity' : 'quantities'} saved.` : 'Nothing changed.');
}

export async function deleteDraft(formData) {
  const user = await requireUser('OWNER');
  const id = Number(formData.get('id'));
  await draft(id, `/admin/grn/${id}`);
  await q("DELETE FROM grns WHERE id = $1 AND status = 'DRAFT'", [id]);
  await logActivity(user.id, 'grn.deleted', grnNo(id));
  back('/admin/grn', 'ok', `${grnNo(id)} deleted.`);
}

/* ---------- Posting and after ---------- */
export async function postGrnAction(formData) {
  const user = await requireUser('OWNER');
  const id = Number(formData.get('id'));
  const path = `/admin/grn/${id}`;
  let r;
  try {
    r = await postGrn({ grnId: id, user });
  } catch (e) {
    if (e instanceof GrnRefused) back(path, 'err', e.message);
    throw e;
  }
  await logActivity(user.id, 'grn.posted', `${grnNo(id)}: ${r.received} units in, ${r.created} new items${r.shortageQty ? `, short ${r.shortageQty} (${lkr(r.shortageValue)})` : ''}`);
  back(path, 'ok', `Posted. ${r.received} units added to stock${r.created ? `, ${r.created} new items created` : ''}.${r.shortageQty ? ` ${r.shortageQty} short (${lkr(r.shortageValue)}): print the shortage claim for the supplier.` : ''}`);
}

export async function voidGrnAction(formData) {
  const user = await requireUser('OWNER');
  const id = Number(formData.get('id'));
  const path = `/admin/grn/${id}`;
  const reason = clean(formData.get('reason'), 200);
  if (formData.get('confirm') !== grnNo(id)) back(path, 'err', `Type ${grnNo(id)} to confirm.`);
  if (!reason) back(path, 'err', 'Give a reason; it is kept with the GRN.');
  let r;
  try {
    r = await voidGrn({ grnId: id, user, reason });
  } catch (e) {
    if (e instanceof GrnRefused) back(path, 'err', e.message);
    throw e;
  }
  await logActivity(user.id, 'grn.voided', `${grnNo(id)}: ${r.units} units taken back out (${reason})`);
  back(path, 'ok', `${grnNo(id)} voided. ${r.units} units taken back out of stock.`);
}

export async function updateClaim(formData) {
  const user = await requireUser('OWNER');
  const id = Number(formData.get('id'));
  const path = `/admin/grn/${id}`;
  const settled = formData.get('claim') === 'settled';
  const creditNote = clean(formData.get('credit_note'), 80);
  if (settled && !creditNote) back(path, 'err', "Enter the supplier's credit note number.");
  await q("UPDATE grns SET claim_status = $1, credit_note = $2 WHERE id = $3 AND status = 'POSTED' AND claim_status <> 'NONE'", [settled ? 'SETTLED' : 'OPEN', creditNote, id]);
  await logActivity(user.id, 'grn.claim', `${grnNo(id)} ${settled ? `settled, credit note ${creditNote}` : 'reopened'}`);
  back(path, 'ok', settled ? `Shortage claim settled with credit note ${creditNote}.` : 'Shortage claim reopened.');
}

export async function markPaid(formData) {
  const user = await requireUser('OWNER');
  const id = Number(formData.get('id'));
  const path = `/admin/grn/${id}`;
  const unpaid = formData.get('unpaid') === '1';
  const paidAt = date(formData.get('paid_at'));
  if (!unpaid && !paidAt) back(path, 'err', 'Enter the date it was paid.');
  await q("UPDATE grns SET paid_at = $1, paid_note = $2 WHERE id = $3 AND status = 'POSTED'", [unpaid ? null : paidAt, unpaid ? '' : clean(formData.get('paid_note'), 200), id]);
  await logActivity(user.id, unpaid ? 'grn.unpaid' : 'grn.paid', `${grnNo(id)}${unpaid ? '' : ` ${paidAt}`}`);
  back(path, 'ok', unpaid ? 'Marked as not paid.' : `Marked as paid on ${paidAt}.`);
}
