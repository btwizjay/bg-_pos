import Link from 'next/link';
import { notFound } from 'next/navigation';
import { q } from '@/lib/db';
import { requireUser } from '@/lib/auth';
import { memberNo, dateTime, rs, pts } from '@/lib/format';
import { receiptNo, PAY_METHODS, cardLabel } from '@/lib/pos-calc';
import { loadSale } from '@/lib/pos';
import { voidSaleAction } from '../actions';
import Flash from '../../Flash';
import SalesTabs from '../SalesTabs';

export const metadata = { title: 'Bill | Branded Gallery Dept. Console' };

// Owner: one bill or return in full, with its returns, the member's points, reprint and void.
export default async function SalePage({ params, searchParams }) {
  await requireUser('OWNER');
  const id = Number((await params).id);
  if (!Number.isInteger(id)) notFound();
  const sp = await searchParams;
  const data = await loadSale(id);
  if (!data) notFound();
  const { sale, items, payments, earned } = data;
  const no = receiptNo(sale);
  const { rows: returns } = await q("SELECT id, kind, total, status, created_at FROM sales WHERE original_sale_id = $1 ORDER BY id", [id]);
  const { rows: pointsRows } = await q("SELECT kind, points, note FROM points_ledger WHERE sale_id = $1 ORDER BY id", [id]);

  return (
    <>
      <SalesTabs />
      <div className="page-head">
        <div>
          <h1>{no}{sale.status === 'VOID' && <span className="pill red" style={{ marginLeft: 10, verticalAlign: 'middle' }}>Void</span>}</h1>
          <p>{sale.kind === 'RETURN' ? 'Return' : 'Bill'} · {dateTime(sale.created_at)} · {sale.cashier || 'Removed account'}</p>
        </div>
        <div className="actions">
          <a className="btn ghost" href={`/pos/receipt/${sale.id}`} target="bgd-receipt">Reprint</a>
          {sale.kind === 'SALE' && sale.status === 'DONE' && <Link className="btn ghost" href={`/pos/returns?no=${no}`}>Return items</Link>}
          <Link className="btn ghost" href="/admin/sales">Back to sales</Link>
        </div>
      </div>
      <Flash ok={sp.ok} err={sp.err} />
      {sale.status === 'VOID' && <div className="warn">Voided {dateTime(sale.voided_at)} by {sale.voided_by_name || 'a removed account'}: {sale.void_reason}</div>}

      <div className="grid2">
        <div className="card">
          <h2>{sale.kind === 'RETURN' ? 'Coming back' : 'Items'}</h2>
          <table className="t">
            <thead><tr><th>Item</th><th className="right">Qty</th><th className="right">Price</th><th className="right">Total</th></tr></thead>
            <tbody>
              {items.map((i) => (
                <tr key={i.id}>
                  <td>{i.name}<div className="small muted">{i.sku}{sale.kind === 'RETURN' && !i.restocked ? ' · not put back on the shelf' : ''}</div></td>
                  <td className="right num">{i.qty}</td>
                  <td className="right num">{rs(i.unit_price)}</td>
                  <td className="right num">{rs(i.total)}{Number(i.discount) > 0 && <div className="small muted">{rs(i.discount)} off</div>}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <dl className="dl" style={{ marginTop: 14 }}>
            <dt>Subtotal</dt><dd className="num">{rs(sale.subtotal)}</dd>
            {Number(sale.discount) > 0 && <><dt>Discounts</dt><dd className="num">−{rs(sale.discount)}</dd></>}
            <dt>{sale.kind === 'RETURN' ? 'Refund' : 'Total'}</dt><dd className="num"><b>{rs(sale.total)}</b></dd>
            {Number(sale.vat) > 0 && <><dt>VAT included</dt><dd className="num">{rs(sale.vat)}</dd></>}
            {sale.note && <><dt>Note</dt><dd>{sale.note}</dd></>}
          </dl>
        </div>
        <div>
          <div className="card">
            <h2>{sale.kind === 'RETURN' ? 'Money back' : 'Payment'}</h2>
            <dl className="dl">
              {payments.map((p) => (
                <span key={p.id} style={{ display: 'contents' }}>
                  <dt>{PAY_METHODS[p.method]}</dt>
                  <dd className="num">{p.method === 'POINTS' ? `${pts(p.amount)} points` : rs(p.amount)}{p.method === 'CARD' && (p.terminal_id || p.card_type || p.approval_code) ? ` · ${cardLabel(p)}` : p.reference ? ` · ${p.reference}` : ''}</dd>
                </span>
              ))}
              {Number(sale.cash_tendered) > 0 && <><dt>Cash handed over</dt><dd className="num">{rs(sale.cash_tendered)}, change {rs(sale.change_given)}</dd></>}
              {sale.original_sale_id && <><dt>Original bill</dt><dd><Link href={`/admin/sales/${sale.original_sale_id}`}>{receiptNo({ id: sale.original_sale_id, kind: 'SALE' })}</Link></dd></>}
            </dl>
          </div>
          <div className="card">
            <h2>Member</h2>
            {sale.member_id ? (
              <dl className="dl">
                <dt>Member</dt><dd><Link href={`/admin/members/${sale.member_id}`}>{sale.full_name}</Link> · {memberNo(sale.member_id)}</dd>
                <dt>Loyalty entry</dt><dd>{sale.purchase_id ? `${earned >= 0 ? `+${pts(earned)}` : pts(earned)} points` : sale.status === 'VOID' ? 'Removed with the void' : 'None'}</dd>
                {pointsRows.map((l, i) => <span key={i} style={{ display: 'contents' }}><dt>{l.kind === 'REDEEM' ? 'Points spent' : 'Points'}</dt><dd className="num">{l.points > 0 ? '+' : ''}{pts(l.points)} · {l.note}</dd></span>)}
              </dl>
            ) : <p className="small muted">Walk-in customer, no member on this bill.</p>}
          </div>
          {returns.length > 0 && (
            <div className="card">
              <h2>Returns against this bill</h2>
              <table className="t">
                <tbody>
                  {returns.map((r) => (
                    <tr key={r.id}><td><Link href={`/admin/sales/${r.id}`}>{receiptNo(r)}</Link>{r.status === 'VOID' && <span className="pill red" style={{ marginLeft: 8 }}>Void</span>}</td><td className="small">{dateTime(r.created_at)}</td><td className="right num refund">−{rs(r.total)}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {sale.status === 'DONE' && (
        <form action={voidSaleAction} className="card">
          <input type="hidden" name="id" value={sale.id} />
          <input type="hidden" name="kind" value={sale.kind} />
          <h2>Void this {sale.kind === 'RETURN' ? 'return' : 'bill'}</h2>
          <p className="small muted" style={{ marginTop: -6 }}>
            For a {sale.kind === 'RETURN' ? 'return' : 'bill'} entered by mistake. Stock goes back, the member&rsquo;s purchase and points are undone and it leaves the drawer count.
            Any money must be handed back by hand. To take back items from a real sale, use Return items instead.
          </p>
          <div className="form cols">
            <div className="field"><label htmlFor="reason">Reason</label><input id="reason" name="reason" required /></div>
            <div className="field"><label htmlFor="confirm">Type {no} to confirm</label><input id="confirm" name="confirm" required autoComplete="off" /></div>
          </div>
          <div className="actions" style={{ marginTop: 12 }}><button className="btn danger" type="submit">Void {no}</button></div>
        </form>
      )}
    </>
  );
}
