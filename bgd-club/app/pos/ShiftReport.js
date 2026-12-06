import { rs, pts, dateTime } from '@/lib/format';
import { PAY_METHODS } from '@/lib/pos-calc';
import { KIND_LABEL } from '@/lib/reports';

const timeOnly = (d) => new Date(d).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Colombo' });

// The drawer count for a shift: takings by payment method and the cash that should be in the drawer.
// Used on the Shift screen, the printed Z report and the owner's shift history.
export default function ShiftReport({ sum }) {
  const { shift } = sum;
  const closed = Boolean(shift.closed_at);
  const diff = closed ? Number(shift.counted_cash) - Number(shift.expected_cash) : null;
  return (
    <div className="shift-report">
      <div className="tk-rows">
        <p><b>Cashier</b><i /><span>{shift.user_name || 'Removed account'}</span></p>
        <p><b>Opened</b><i /><span>{dateTime(shift.opened_at)}</span></p>
        {closed && <p><b>Closed</b><i /><span>{dateTime(shift.closed_at)}</span></p>}
        <p><b>Bills</b><i /><span>{sum.sales}</span></p>
        <p><b>Returns</b><i /><span>{sum.returns}</span></p>
        {sum.voided > 0 && <p><b>Voided</b><i /><span>{sum.voided}</span></p>}
      </div>
      <p className="tk-head">Takings</p>
      <div className="tk-rows">
        <p><b>Sales</b><i /><span>{rs(sum.salesTotal)}</span></p>
        <p><b>Discounts given</b><i /><span>{rs(sum.discounts)}</span></p>
        <p><b>Returns</b><i /><span>−{rs(sum.returnsTotal)}</span></p>
        <p><b>Net</b><i /><span><strong>{rs(sum.net)}</strong></span></p>
        {sum.vat > 0 && <p><b>VAT included</b><i /><span>{rs(sum.vat)}</span></p>}
      </div>
      <p className="tk-head">By payment</p>
      <div className="tk-rows">
        {sum.methods.map((m) => (
          <p key={m.method}>
            <b>{PAY_METHODS[m.method]}</b><i />
            <span>{m.method === 'POINTS' ? `${pts(m.net)} pts` : rs(m.net)}{m.refunds > 0 ? ` (${m.method === 'POINTS' ? pts(m.refunds) : rs(m.refunds)} back)` : ''}</span>
          </p>
        ))}
      </div>
      {sum.kinds && (
        <>
          <p className="tk-head">Branded / Unbranded</p>
          <div className="tk-rows">
            {sum.kinds.filter((k) => k.unitsOut || k.unitsBack || k.kind !== 'QUICK').map((k) => (
              <p key={k.kind}><b>{KIND_LABEL[k.kind]} ({k.unitsOut - k.unitsBack})</b><i /><span>{rs(k.net)}</span></p>
            ))}
          </div>
        </>
      )}
      {sum.machines?.length > 0 && (
        <>
          <p className="tk-head">Card machines, for settlement</p>
          <div className="tk-rows">
            {sum.machines.map((m) => (
              <p key={m.name}><b>{m.name} ({m.slips})</b><i /><span>{rs(m.net)}{m.refunds > 0 ? ` (${rs(m.refunds)} back)` : ''}</span></p>
            ))}
          </div>
        </>
      )}
      <p className="tk-head">Cash drawer</p>
      <div className="tk-rows">
        <p><b>Opening float</b><i /><span>{rs(shift.opening_float)}</span></p>
        <p><b>Cash sales less refunds</b><i /><span>{rs(sum.methods[0].net)}</span></p>
        {sum.cashIn > 0 && <p><b>Paid in</b><i /><span>{rs(sum.cashIn)}</span></p>}
        {sum.cashOut > 0 && <p><b>Paid out</b><i /><span>−{rs(sum.cashOut)}</span></p>}
        <p><b>Should be in the drawer</b><i /><span><strong>{rs(closed ? shift.expected_cash : sum.expected)}</strong></span></p>
        {closed && <p><b>Counted</b><i /><span>{rs(shift.counted_cash)}</span></p>}
        {closed && <p><b>{diff === 0 ? 'Balanced' : diff > 0 ? 'Over' : 'Short'}</b><i /><span><strong>{diff === 0 ? '—' : rs(Math.abs(diff))}</strong></span></p>}
      </div>
      {sum.drawerOpens?.length > 0 && (
        <>
          <p className="tk-head">Drawer opened without a sale ({sum.drawerOpens.length})</p>
          <div className="tk-rows">
            {sum.drawerOpens.map((d, i) => <p key={i}><b>{timeOnly(d.created_at)} {d.by_name || ''}</b><i /><span>{d.reason}</span></p>)}
          </div>
        </>
      )}
      {closed && shift.note && <p className="tk-small" style={{ textAlign: 'left', marginTop: '3mm' }}>Note: {shift.note}</p>}
    </div>
  );
}
