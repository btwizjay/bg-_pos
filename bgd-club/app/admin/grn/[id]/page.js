import Link from 'next/link';
import { notFound } from 'next/navigation';
import { q } from '@/lib/db';
import { requireUser } from '@/lib/auth';
import { dateOnly, dateTime, rs, todayLK } from '@/lib/format';
import { grnNo, grnTotals, lkr } from '@/lib/grn';
import { updateGrnHeader, uploadLines, addLine, saveReceived, removeLine, deleteDraft, postGrnAction, voidGrnAction, updateClaim, markPaid } from '../actions';
import Flash from '../../Flash';
import GrnTabs from '../GrnTabs';
import PrintButton from '../../sales/skus/PrintButton';

export const metadata = { title: 'GRN | Branded Gallery Dept. Console' };

const money = (n) => Number(n || 0).toLocaleString('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// Owner: one delivery. As a draft: its lines, what arrived of each, then Post. Posted: the record, the shortage
// claim, payment, and printing.
export default async function GrnPage({ params, searchParams }) {
  await requireUser('OWNER');
  const id = Number((await params).id);
  if (!Number.isInteger(id)) notFound();
  const sp = await searchParams;
  const [{ rows }, { rows: lines }, t] = await Promise.all([
    q(`SELECT g.*, s.name AS supplier, s.credit_days, cu.name AS created_name, pu.name AS posted_name, vu.name AS voided_name
       FROM grns g JOIN suppliers s ON s.id = g.supplier_id LEFT JOIN users cu ON cu.id = g.created_by
       LEFT JOIN users pu ON pu.id = g.posted_by LEFT JOIN users vu ON vu.id = g.voided_by WHERE g.id = $1`, [id]),
    q(`SELECT l.*, v.id AS known_id, p.id AS product_id FROM grn_lines l
       LEFT JOIN product_variants v ON v.id = COALESCE(l.variant_id, (SELECT x.id FROM product_variants x WHERE lower(x.sku) = lower(l.sku) OR (l.barcode <> '' AND x.barcode = l.barcode) LIMIT 1))
       LEFT JOIN products p ON p.id = v.product_id WHERE l.grn_id = $1 ORDER BY l.id`, [id]),
    grnTotals(id),
  ]);
  const g = rows[0];
  if (!g) notFound();
  const no = grnNo(id);
  const isDraft = g.status === 'DRAFT';
  const shortLines = lines.filter((l) => l.invoiced_qty > l.received_qty);
  const newLines = lines.filter((l) => !l.known_id).length;
  // Payment follows the total printed on the invoice when it was entered; the lines can differ by the supplier's rounding.
  const printed = g.invoice_total === null ? null : Number(g.invoice_total);
  const billed = printed ?? t.invoiced_value;
  const diff = printed === null ? 0 : Math.round((printed - t.invoiced_value) * 100) / 100;
  const payable = billed - (g.claim_status === 'SETTLED' ? t.short_value : 0);
  const overdue = g.status === 'POSTED' && !g.paid_at && g.due_date && g.due_date < todayLK();

  return (
    <>
      <GrnTabs />
      <div className="page-head">
        <div>
          <h1>{no} <span className={`pill${isDraft ? '' : g.status === 'VOID' ? ' red' : ' dark'}`} style={{ verticalAlign: 'middle', marginLeft: 6 }}>{isDraft ? 'Draft' : g.status === 'VOID' ? 'Void' : 'Posted'}</span></h1>
          <p>{g.supplier} · invoice {g.invoice_no}{g.invoice_date ? ` of ${dateOnly(g.invoice_date)}` : ''} · arrived {dateOnly(g.received_date)}{g.note ? ` · ${g.note}` : ''}</p>
        </div>
        <div className="actions no-print">
          {g.status === 'POSTED' && Number(t.received_qty) > 0 && <a className="btn" href={`/pos/labels/grn/${id}`} target="_blank" rel="noopener">Print price labels ({t.received_qty})</a>}
          <PrintButton />
          {t.short_qty > 0 && !isDraft && <Link className="btn ghost" href={`/admin/grn/${id}/claim`}>Shortage claim</Link>}
          <Link className="btn ghost" href="/admin/grn">Back</Link>
        </div>
      </div>
      <Flash ok={sp.ok} err={sp.err} />
      {g.status === 'VOID' && <div className="warn">Voided {dateTime(g.voided_at)} by {g.voided_name || 'a removed account'}: {g.void_reason}. Its stock was taken back out.</div>}

      {printed !== null && t.lines > 0 && diff !== 0 && (
        <div className={Math.abs(diff) <= 1 ? 'warn' : 'flash err'}>
          The lines add up to {lkr(t.invoiced_value)}; the invoice total is {lkr(printed)} ({diff > 0 ? '+' : ''}{lkr(diff)}).
          {Math.abs(diff) <= 1 ? ' That is the supplier rounding its line amounts; payment follows the invoice total.' : ' Check the lines against the invoice: something is missing or entered differently.'}
        </div>
      )}
      {printed !== null && t.lines > 0 && diff === 0 && <div className="flash">The lines add up to the invoice total, {lkr(printed)}.</div>}
      <div className="kpis">
        <div className="kpi"><div className="l">Invoiced</div><div className="v num" style={{ fontSize: 20, paddingTop: 8 }}>{lkr(billed)}</div><div className="small muted">{t.invoiced_qty} items, {t.lines} lines</div></div>
        <div className="kpi"><div className="l">Received</div><div className="v num" style={{ fontSize: 20, paddingTop: 8 }}>{lkr(t.received_value)}</div><div className="small muted">{t.received_qty} items{t.over_qty ? `, ${t.over_qty} more than invoiced` : ''}</div></div>
        <div className="kpi"><div className="l">Short</div><div className={`v num${t.short_qty ? ' refund' : ''}`} style={{ fontSize: 20, paddingTop: 8 }}>{lkr(t.short_value)}</div><div className="small muted">{t.short_qty} items{g.claim_status === 'SETTLED' ? `, credited (${g.credit_note})` : g.claim_status === 'OPEN' ? ', claim open' : ''}</div></div>
        <div className="kpi"><div className="l">{g.paid_at ? 'Paid' : 'To pay'}</div><div className={`v num${overdue ? ' refund' : ''}`} style={{ fontSize: 20, paddingTop: 8 }}>{lkr(payable)}</div><div className="small muted">{g.paid_at ? `on ${dateOnly(g.paid_at)}` : g.due_date ? `due ${dateOnly(g.due_date)}${overdue ? ', overdue' : ''}` : 'no due date'}</div></div>
      </div>

      {isDraft && (
        <>
          <details className="card no-print">
            <summary style={{ cursor: 'pointer', fontWeight: 500 }}>Invoice details</summary>
            <form action={updateGrnHeader} className="form" style={{ marginTop: 14 }}>
              <input type="hidden" name="id" value={id} />
              <div className="form cols">
                <div className="field"><label>Supplier invoice number</label><input name="invoice_no" defaultValue={g.invoice_no} required /></div>
                <div className="field"><label>Invoice date</label><input type="date" name="invoice_date" defaultValue={g.invoice_date || ''} /></div>
                <div className="field"><label>Goods arrived</label><input type="date" name="received_date" defaultValue={g.received_date} required /></div>
                <div className="field"><label>Payment due</label><input type="date" name="due_date" defaultValue={g.due_date || ''} /></div>
                <div className="field"><label>Invoice total, as printed (LKR)</label><input name="invoice_total" inputMode="decimal" defaultValue={g.invoice_total ?? ''} /></div>
              </div>
              <div className="field"><label>Note</label><input name="note" defaultValue={g.note} /></div>
              <div className="actions"><button className="btn small" type="submit">Save details</button></div>
            </form>
          </details>
          <div className="grid2 no-print">
            <form action={uploadLines} className="card form">
              <input type="hidden" name="id" value={id} />
              <h2 style={{ margin: 0 }}>Add lines from a CSV</h2>
              <p className="small muted" style={{ margin: 0 }}>Columns: name, sku and invoiced (or qty); received (empty means all arrived), cost, price, and any of brand, category, size, colour, barcode. <a href="/admin/grn/template">Download a template</a>.</p>
              <div className="field"><input type="file" name="file" accept=".csv,text/csv" required /></div>
              <div className="actions"><button className="btn small" type="submit">Add lines</button></div>
            </form>
            <form action={addLine} className="card form">
              <input type="hidden" name="id" value={id} />
              <h2 style={{ margin: 0 }}>Add one line</h2>
              <div className="form cols">
                <div className="field"><label>SKU or barcode</label><input name="code" required autoComplete="off" placeholder="Scan the tag" /></div>
                <div className="field"><label>Invoiced</label><input name="invoiced" inputMode="numeric" defaultValue="1" required /></div>
                <div className="field"><label>Received</label><input name="received" inputMode="numeric" placeholder="Same" /></div>
                <div className="field"><label>Unit cost (LKR)</label><input name="cost" inputMode="decimal" placeholder="2,799.30" /></div>
              </div>
              <details>
                <summary className="small" style={{ cursor: 'pointer' }}>Not in the catalogue yet? Its details</summary>
                <div className="form cols" style={{ marginTop: 10 }}>
                  <div className="field"><label>Name</label><input name="name" /></div>
                  <div className="field"><label>Brand</label><input name="brand" /></div>
                  <div className="field"><label>Size</label><input name="size" /></div>
                  <div className="field"><label>Colour</label><input name="colour" /></div>
                  <div className="field"><label>Barcode</label><input name="barcode" /></div>
                  <div className="field"><label>Selling price (Rs)</label><input name="price" inputMode="numeric" /></div>
                </div>
              </details>
              <div className="actions"><button className="btn small" type="submit">Add line</button></div>
            </form>
          </div>
        </>
      )}

      <div className="card">
        <div className="actions" style={{ justifyContent: 'space-between', marginBottom: 12 }}>
          <h2 style={{ margin: 0 }}>Lines</h2>
          {isDraft && lines.length > 0 && <span className="small muted">Count what arrived and correct the Received column, then Save. {newLines > 0 ? `${newLines} ${newLines === 1 ? 'line is a new product' : 'lines are new products'}, created when you post.` : ''}</span>}
        </div>
        {lines.length === 0 ? <p className="small muted">No lines yet.</p> : (
          <form action={saveReceived}>
            <input type="hidden" name="id" value={id} />
            {/* First in the form, so Enter in a Received box saves instead of pressing a line's Remove. */}
            {isDraft && <button type="submit" className="sr-default" tabIndex={-1} aria-hidden="true">Save</button>}
            <div className="table-scroll">
              <table className="t grn-lines">
                <thead><tr><th>SKU</th><th>Item</th><th className="right">Invoiced</th><th className="right">Received</th><th className="right">Short</th><th className="right">Unit cost</th><th className="right">Value</th>{isDraft && <th className="no-print" />}</tr></thead>
                <tbody>
                  {lines.map((l) => {
                    const short = l.invoiced_qty - l.received_qty;
                    return (
                      <tr key={l.id} className={short > 0 ? 'short' : ''}>
                        <td className="num">{l.product_id ? <Link href={`/admin/products/${l.product_id}`}>{l.sku}</Link> : l.sku}{l.barcode && l.barcode !== l.sku ? <div className="small muted">{l.barcode}</div> : null}</td>
                        <td>{l.name}{(l.size || l.colour) && <div className="small muted">{[l.size, l.colour].filter(Boolean).join(' · ')}</div>}
                          {!l.known_id && isDraft && <div><span className="pill">New{l.selling_price !== null ? `, ${rs(l.selling_price)}` : ', needs a price'}</span></div>}
                          {l.created_product && !isDraft && <div><span className="pill">Created by this GRN</span></div>}</td>
                        <td className="right num">{l.invoiced_qty}</td>
                        <td className="right num">{isDraft ? <input className="grn-recv" name={`recv_${l.id}`} defaultValue={l.received_qty} inputMode="numeric" aria-label={`Received ${l.sku}`} /> : l.received_qty}</td>
                        <td className="right num">{short > 0 ? <span className="refund">{short}</span> : short < 0 ? <span className="small">+{-short} extra</span> : ''}</td>
                        <td className="right num">{money(l.unit_cost)}</td>
                        <td className="right num">{money(Number(l.unit_cost) * l.invoiced_qty)}</td>
                        {isDraft && <td className="right no-print"><button className="btn ghost small" type="submit" formAction={removeLine.bind(null, l.id)}>Remove</button></td>}
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot><tr><td colSpan={2}><b>{t.lines} lines</b></td><td className="right num"><b>{t.invoiced_qty}</b></td><td className="right num"><b>{t.received_qty}</b></td><td className="right num"><b>{t.short_qty || ''}</b></td><td /><td className="right num"><b>{money(t.invoiced_value)}</b></td>{isDraft && <td className="no-print" />}</tr></tfoot>
              </table>
            </div>
            {isDraft && <div className="actions no-print" style={{ marginTop: 12 }}><button className="btn" type="submit">Save received quantities</button></div>}
          </form>
        )}
      </div>

      {isDraft && lines.length > 0 && (
        <form action={postGrnAction} className="card no-print">
          <input type="hidden" name="id" value={id} />
          <h2>Post this GRN</h2>
          <p className="small muted" style={{ marginTop: -6 }}>
            Adds the {t.received_qty} received items to stock{newLines ? ` and creates ${newLines} new ${newLines === 1 ? 'item' : 'items'}` : ''}. Existing products keep their selling prices; their cost becomes this invoice&rsquo;s.
            {t.short_qty > 0 && ` ${t.short_qty} items (${lkr(t.short_value)}) are short: a shortage claim opens for ${g.supplier}.`} After posting the lines cannot change.
          </p>
          <button className="btn" type="submit">Post {no}</button>
        </form>
      )}

      {g.status === 'POSTED' && (
        <div className="grid2 no-print">
          {g.claim_status !== 'NONE' && (
            <form action={updateClaim} className="card form">
              <input type="hidden" name="id" value={id} />
              <input type="hidden" name="claim" value={g.claim_status === 'OPEN' ? 'settled' : 'open'} />
              <h2 style={{ margin: 0 }}>Shortage claim: {lkr(t.short_value)}</h2>
              <p className="small muted" style={{ margin: 0 }}>{shortLines.length} {shortLines.length === 1 ? 'line' : 'lines'}, {t.short_qty} items not received. <Link href={`/admin/grn/${id}/claim`}>Print the claim</Link> for {g.supplier}.</p>
              <div className="field"><label>Supplier credit note number</label><input name="credit_note" defaultValue={g.credit_note} /></div>
              <div className="actions">
                {g.claim_status === 'OPEN'
                  ? <button className="btn small" type="submit">Credit note received</button>
                  : <button className="btn ghost small" type="submit">Reopen the claim</button>}
              </div>
            </form>
          )}
          <form action={markPaid} className="card form">
            <input type="hidden" name="id" value={id} />
            <h2 style={{ margin: 0 }}>Payment</h2>
            {g.paid_at ? (
              <>
                <p className="small" style={{ margin: 0 }}>Paid on {dateOnly(g.paid_at)}{g.paid_note ? ` · ${g.paid_note}` : ''}.</p>
                <input type="hidden" name="unpaid" value="1" />
                <div className="actions"><button className="btn ghost small" type="submit">Mark as not paid</button></div>
              </>
            ) : (
              <>
                <p className="small muted" style={{ margin: 0 }}>{lkr(payable)} {g.due_date ? `due ${dateOnly(g.due_date)}` : ''}{g.claim_status === 'OPEN' ? ` (${lkr(billed - t.short_value)} if the shortage is credited)` : ''}.</p>
                <div className="form cols">
                  <div className="field"><label>Paid on</label><input type="date" name="paid_at" defaultValue={todayLK()} /></div>
                  <div className="field"><label>Cheque or reference</label><input name="paid_note" /></div>
                </div>
                <div className="actions"><button className="btn small" type="submit">Mark as paid</button></div>
              </>
            )}
          </form>
        </div>
      )}

      <p className="small muted">Started by {g.created_name || 'a removed account'} on {dateTime(g.created_at)}{g.posted_at ? ` · posted by ${g.posted_name || 'a removed account'} on ${dateTime(g.posted_at)}` : ''}.</p>

      {isDraft && (
        <form action={deleteDraft} className="no-print">
          <input type="hidden" name="id" value={id} />
          <button className="btn danger small" type="submit">Delete this draft</button>
        </form>
      )}
      {g.status === 'POSTED' && (
        <form action={voidGrnAction} className="card no-print">
          <input type="hidden" name="id" value={id} />
          <h2>Void this GRN</h2>
          <p className="small muted" style={{ marginTop: -6 }}>For a GRN entered by mistake: takes its {t.received_qty} items back out of stock. Products it created stay in the catalogue.</p>
          <div className="form cols">
            <div className="field"><label>Reason</label><input name="reason" required /></div>
            <div className="field"><label>Type {no} to confirm</label><input name="confirm" required autoComplete="off" /></div>
          </div>
          <div className="actions" style={{ marginTop: 12 }}><button className="btn danger" type="submit">Void {no}</button></div>
        </form>
      )}
    </>
  );
}
