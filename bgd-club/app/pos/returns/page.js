import { redirect } from 'next/navigation';
import { getUser } from '@/lib/auth';
import { rs, pts, dateTime, memberNo, displayPhone } from '@/lib/format';
import { parseReceiptNo, receiptNo, PAY_METHODS } from '@/lib/pos-calc';
import { openShiftFor, saleForReturn, activeTerminals } from '@/lib/pos';
import { q } from '@/lib/db';
import PosShell from '../PosShell';
import ReturnForm from './ReturnForm';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Returns | Branded Gallery Dept.', robots: { index: false, follow: false } };

// Returns against a bill: scan the QR code on the receipt (or type its number), choose what is coming back,
// and how the money goes back. Exchanges are a return and then a new bill.
export default async function Returns({ searchParams }) {
  const user = await getUser();
  if (!user) redirect('/admin/login?next=/pos');
  const sp = await searchParams;
  const raw = String(sp.no || '').trim();
  const id = raw ? parseReceiptNo(raw) : null;
  const shift = await openShiftFor(user.id);
  const found = id ? await saleForReturn(id) : null;
  const sale = found?.sale;
  const { rows: payments } = sale ? await q('SELECT method, amount FROM sale_payments WHERE sale_id = $1', [sale.id]) : { rows: [] };

  let problem = '';
  if (raw && !id) problem = `“${raw}” is not a receipt number. It looks like INV-000123.`;
  else if (id && !sale) problem = `No bill ${receiptNo(id)}.`;
  else if (sale?.kind === 'RETURN') problem = `${receiptNo(sale)} is a return. Scan the original bill instead.`;
  else if (sale?.status === 'VOID') problem = `${receiptNo(sale)} was voided, so nothing can come back from it.`;
  const usable = sale && !problem;

  return (
    <PosShell title="Returns" userName={user.name}>
      {!shift && <div className="warn">Open your shift on the till before taking a return, so any cash refund is in the drawer count. <a href="/pos">Open the till</a></div>}
      <form className="filters counter-search" method="get">
        <input type="search" name="no" defaultValue={raw} placeholder="Scan the receipt QR code or type its number, e.g. INV-000123" autoFocus={!usable} aria-label="Receipt number" />
        <button className="btn" type="submit">Find bill</button>
      </form>
      {problem && <div className="flash err" role="alert">{problem}</div>}

      {usable && (
        <div className="card">
          <div className="actions" style={{ justifyContent: 'space-between', marginBottom: 12 }}>
            <div>
              <h2 style={{ margin: 0 }}>{receiptNo(sale)} · {rs(sale.total)}</h2>
              <div className="small muted">
                {dateTime(sale.created_at)}
                {sale.member_id ? ` · ${sale.full_name}, ${memberNo(sale.member_id)}, ${displayPhone(sale.phone)}` : ' · Walk-in customer'}
                {' · Paid '}{payments.map((p) => (p.method === 'POINTS' ? `${pts(p.amount)} points` : `${PAY_METHODS[p.method].toLowerCase()} ${rs(p.amount)}`)).join(', ')}
              </div>
            </div>
            <a className="btn ghost small" href={`/pos/receipt/${sale.id}`} target="bgd-receipt">Reprint bill</a>
          </div>
          <ReturnForm
            saleId={sale.id}
            canReturn={Boolean(shift)}
            pointsPaid={sale.points_used}
            saleTotal={Number(sale.total)}
            hasMember={Boolean(sale.member_id)}
            terminals={await activeTerminals()}
            items={found.items.map((i) => ({ id: i.id, name: i.name, sku: i.sku, qty: i.qty, returned: i.returned, unitPrice: Number(i.unit_price), total: Number(i.total), refunded: Number(i.refunded), restockable: Boolean(i.variant_id) }))}
          />
        </div>
      )}
    </PosShell>
  );
}
