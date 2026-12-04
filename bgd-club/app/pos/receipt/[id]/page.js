import { notFound, redirect } from 'next/navigation';
import { getUser } from '@/lib/auth';
import { getSettings } from '@/lib/settings';
import { rs, pts, dateTime, memberNo } from '@/lib/format';
import { PAY_METHODS, cardLabel, receiptNo } from '@/lib/pos-calc';
import { posSettings, loadSale } from '@/lib/pos';
import { codeQrSvg } from '@/lib/qr';
import AutoPrint from '../../../register/ticket/[id]/AutoPrint';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Receipt | Branded Gallery Dept.', robots: { index: false, follow: false } };

// The bill or return receipt for the 80 mm counter printer, in the same black-on-white style as the member
// ticket. Its QR code is the receipt number, which the scanner reads straight into Returns.
export default async function Receipt({ params }) {
  const user = await getUser();
  if (!user) redirect('/admin/login?next=/pos');
  const id = Number((await params).id);
  if (!Number.isInteger(id)) notFound();
  const [data, s] = await Promise.all([loadSale(id), getSettings()]);
  if (!data) notFound();
  const { sale, items, payments, earned } = data;
  const ps = posSettings(s);
  const no = receiptNo(sale);
  const ret = sale.kind === 'RETURN';
  const qr = await codeQrSvg(no);
  const cashPaid = payments.find((p) => p.method === 'CASH');

  return (
    <main className="tk-page">
      <AutoPrint />
      <article className="ticket receipt">
        <img className="tk-logo" src="/brand/bgd-logo-mono.png" alt={ps.shopName} />
        {ps.address && <p className="tk-where">{ps.address}</p>}
        {ps.phone && <p className="tk-where">{ps.phone}</p>}
        {ps.vatNo && <p className="tk-where">VAT reg. {ps.vatNo}</p>}

        <p className="rc-kind">{ret ? 'Return' : 'Receipt'}</p>
        {sale.status === 'VOID' && <p className="rc-void">Void</p>}
        <div className="tk-rows">
          <p><b>{ret ? 'Return no.' : 'Receipt no.'}</b><i /><span>{no}</span></p>
          {ret && sale.original_sale_id && <p><b>Original bill</b><i /><span>{receiptNo({ id: sale.original_sale_id, kind: 'SALE' })}</span></p>}
          <p><b>Date</b><i /><span>{dateTime(sale.created_at)}</span></p>
          <p><b>Cashier</b><i /><span>{sale.cashier || '—'}</span></p>
          {sale.member_id && <p><b>Member</b><i /><span>{memberNo(sale.member_id)}</span></p>}
        </div>

        <p className="tk-head">{ret ? 'Coming back' : 'Items'}</p>
        <ul className="rc-items">
          {items.map((i) => (
            <li key={i.id}>
              <p className="rc-name">{i.name}</p>
              <p className="rc-line">
                <span>{i.qty} × {rs(i.unit_price)}</span>
                <span>{rs(i.qty * i.unit_price)}</span>
              </p>
              {Number(i.discount) > 0 && <p className="rc-line rc-off"><span>Discount</span><span>−{rs(i.discount)}</span></p>}
            </li>
          ))}
        </ul>

        <div className="rc-sum">
          <p><span>Subtotal</span><span>{rs(sale.subtotal)}</span></p>
          {Number(sale.discount) > 0 && <p><span>Discounts</span><span>−{rs(sale.discount)}</span></p>}
          <p className="rc-total"><span>{ret ? 'Refund' : 'Total'}</span><span>{rs(sale.total)}</span></p>
          {Number(sale.vat) > 0 && <p className="rc-small"><span>Includes VAT {ps.vatPct}%</span><span>{rs(sale.vat)}</span></p>}
        </div>

        <div className="rc-sum rc-pay">
          {payments.map((p) => (
            <p key={p.id}>
              <span>{ret ? `Back as ${PAY_METHODS[p.method].toLowerCase()}` : PAY_METHODS[p.method]}{p.method === 'CARD' && (p.terminal_id || p.card_type || p.approval_code) ? ` (${cardLabel(p)})` : p.reference ? ` (${p.reference})` : ''}</span>
              <span>{p.method === 'POINTS' ? `${pts(p.amount)} pts` : rs(p.method === 'CASH' && !ret && sale.cash_tendered ? sale.cash_tendered : p.amount)}</span>
            </p>
          ))}
          {!ret && cashPaid && Number(sale.change_given) > 0 && <p><span>Change</span><span>{rs(sale.change_given)}</span></p>}
        </div>

        {sale.member_id && (
          <div className="tk-numbox rc-member">
            <p className="tk-label">{sale.full_name ? `${sale.full_name.split(' ')[0]}'s points` : 'Points'}</p>
            {!ret && <p className="rc-earned">{earned > 0 ? `+${pts(earned)} earned` : 'No points on this bill'}</p>}
            {ret && earned < 0 && <p className="rc-earned">{pts(-earned)} points taken back</p>}
            <p className="tk-name">Balance {pts(sale.points_balance)} points{sale.tier ? ` · ${sale.tier}` : ''}</p>
          </div>
        )}

        <div className="tk-qr">
          <span className="c tl" /><span className="c tr" /><span className="c bl" /><span className="c br" />
          <div dangerouslySetInnerHTML={{ __html: qr }} />
        </div>
        <p className="tk-scan">{no}</p>

        {ps.footer && <p className="rc-footer">{ps.footer}</p>}
        <p className="tk-printed">Printed {dateTime(new Date())}</p>
      </article>
    </main>
  );
}
