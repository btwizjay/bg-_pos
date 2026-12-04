import Link from 'next/link';
import { notFound } from 'next/navigation';
import { q } from '@/lib/db';
import { requireUser } from '@/lib/auth';
import { getSettings } from '@/lib/settings';
import { dateOnly, todayLK } from '@/lib/format';
import { grnNo, lkr } from '@/lib/grn';
import { posSettings } from '@/lib/pos';
import PrintButton from '../../../sales/skus/PrintButton';

export const metadata = { title: 'Shortage claim | Branded Gallery Dept. Console' };

const money = (n) => Number(n || 0).toLocaleString('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// Owner: a letter to the supplier listing what was invoiced but not received, to ask for a credit note.
// Prints on A4 without the console around it.
export default async function Claim({ params }) {
  await requireUser('OWNER');
  const id = Number((await params).id);
  if (!Number.isInteger(id)) notFound();
  const [{ rows }, { rows: lines }, s] = await Promise.all([
    q('SELECT g.*, s.name AS supplier, s.address, s.phone, s.email FROM grns g JOIN suppliers s ON s.id = g.supplier_id WHERE g.id = $1', [id]),
    q('SELECT * FROM grn_lines WHERE grn_id = $1 AND invoiced_qty > received_qty ORDER BY id', [id]),
    getSettings(),
  ]);
  const g = rows[0];
  if (!g) notFound();
  const ps = posSettings(s);
  const total = lines.reduce((a, l) => a + Math.round((l.invoiced_qty - l.received_qty) * Number(l.unit_cost) * 100) / 100, 0);
  const qty = lines.reduce((a, l) => a + l.invoiced_qty - l.received_qty, 0);

  return (
    <article className="claim">
      <div className="actions no-print" style={{ marginBottom: 20 }}>
        <PrintButton />
        <Link className="btn ghost" href={`/admin/grn/${id}`}>Back to {grnNo(id)}</Link>
      </div>
      <header className="claim-head">
        <div>
          <h1>{ps.shopName}</h1>
          <p>{ps.address}{ps.phone ? ` · ${ps.phone}` : ''}</p>
        </div>
        <div className="claim-meta">
          <p><b>Shortage claim</b></p>
          <p>Date {dateOnly(todayLK())}</p>
          <p>Our ref. {grnNo(id)}</p>
        </div>
      </header>
      <p className="claim-to"><b>To:</b> {g.supplier}{g.address ? `, ${g.address}` : ''}</p>
      <p>
        Your invoice <b>{g.invoice_no}</b>{g.invoice_date ? ` dated ${dateOnly(g.invoice_date)}` : ''} was checked against the goods we received on {dateOnly(g.received_date)}.
        {lines.length ? ` The items below were invoiced but not received. Please send a credit note for ${lkr(total)}.` : ' Every invoiced item was received.'}
      </p>
      {lines.length > 0 && (
        <table className="t claim-table">
          <thead><tr><th>Item code</th><th>Description</th><th className="right">Invoiced</th><th className="right">Received</th><th className="right">Short</th><th className="right">Unit price</th><th className="right">Amount</th></tr></thead>
          <tbody>
            {lines.map((l) => {
              const short = l.invoiced_qty - l.received_qty;
              return (
                <tr key={l.id}>
                  <td className="num">{l.sku}{l.barcode && l.barcode !== l.sku ? <div className="small">{l.barcode}</div> : null}</td>
                  <td>{l.name}{l.size ? ` · ${l.size}` : ''}</td>
                  <td className="right num">{l.invoiced_qty}</td>
                  <td className="right num">{l.received_qty}</td>
                  <td className="right num"><b>{short}</b></td>
                  <td className="right num">{money(l.unit_cost)}</td>
                  <td className="right num">{money(short * Number(l.unit_cost))}</td>
                </tr>
              );
            })}
          </tbody>
          <tfoot><tr><td colSpan={4}><b>Total</b></td><td className="right num"><b>{qty}</b></td><td /><td className="right num"><b>{money(total)}</b></td></tr></tfoot>
        </table>
      )}
      <div className="claim-sign">
        <p>Checked by ..............................................</p>
        <p>Signature ..............................................</p>
      </div>
    </article>
  );
}
