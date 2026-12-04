'use client';

import { useState } from 'react';
import Link from 'next/link';
import { rs, pts } from '@/lib/format';
import { tillReturn } from '../actions';

// What is coming back from the bill, whether each item goes back on the shelf, and how the money goes back.
// The amounts shown are an estimate; the console works out the exact refund when it is saved.
export default function ReturnForm({ saleId, canReturn, items, pointsPaid, saleTotal, hasMember, terminals = [] }) {
  const [qty, setQty] = useState(() => Object.fromEntries(items.map((i) => [i.id, 0])));
  const [restock, setRestock] = useState(() => Object.fromEntries(items.map((i) => [i.id, i.restockable])));
  const [method, setMethod] = useState('CASH');
  const [reference, setReference] = useState('');
  const [terminalId, setTerminalId] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(null);

  const lineRefund = (i) => {
    const n = qty[i.id] || 0;
    if (!n) return 0;
    return n === i.qty - i.returned ? i.total - i.refunded : Math.round((i.total * n) / i.qty);
  };
  const refund = items.reduce((a, i) => a + lineRefund(i), 0);
  const pointsBack = saleTotal > 0 ? Math.min(Math.round((refund * pointsPaid) / saleTotal), refund) : 0;
  const any = refund > 0 || items.some((i) => qty[i.id] > 0);

  async function submit(e) {
    e.preventDefault();
    if (!any || busy) return;
    setBusy(true);
    setError('');
    const receipt = window.open('about:blank', 'bgd-receipt', 'popup,width=420,height=760');
    const r = await tillReturn({
      saleId,
      method,
      reference,
      terminalId: method === 'CARD' && terminalId ? Number(terminalId) : null,
      note,
      items: items.filter((i) => qty[i.id] > 0).map((i) => ({ itemId: i.id, qty: qty[i.id], restock: restock[i.id] })),
    });
    setBusy(false);
    if (r.error) { receipt?.close(); setError(r.error); return; }
    if (receipt) receipt.location.href = `/pos/receipt/${r.saleId}`;
    setDone(r);
  }

  if (done) {
    return (
      <div className="points-done" role="status">
        <b>{done.receiptNo}: {rs(done.refund)} refunded.</b>
        <span>
          {done.moneyBack > 0 && `Give back ${rs(done.moneyBack)} by ${method === 'CASH' ? 'cash' : method === 'CARD' ? 'card' : 'bank transfer'}.`}
          {done.pointsBack > 0 && ` ${pts(done.pointsBack)} points went back to the member.`}
        </span>
        <div className="actions">
          <Link className="btn small" href="/pos">Back to the till</Link>
          <Link className="btn ghost small" href="/pos/returns">Another return</Link>
          <a className="btn ghost small" href={`/pos/receipt/${done.saleId}`} target="bgd-receipt">Print again</a>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="form">
      <div className="table-scroll">
        <table className="t">
          <thead><tr><th>Item</th><th className="right">Bought</th><th className="right">Paid</th><th className="right">Coming back</th><th>Back on the shelf</th></tr></thead>
          <tbody>
            {items.map((i) => {
              const left = i.qty - i.returned;
              return (
                <tr key={i.id}>
                  <td>{i.name}<div className="small muted">{i.sku}{i.returned > 0 ? ` · ${i.returned} already back` : ''}</div></td>
                  <td className="right num">{i.qty} × {rs(i.unitPrice)}</td>
                  <td className="right num">{rs(i.total)}</td>
                  <td className="right">
                    {left > 0 ? (
                      <select value={qty[i.id]} onChange={(e) => setQty((q) => ({ ...q, [i.id]: Number(e.target.value) }))} aria-label={`How many ${i.name}`}>
                        {Array.from({ length: left + 1 }, (_, n) => <option key={n} value={n}>{n}</option>)}
                      </select>
                    ) : <span className="muted small">All back</span>}
                  </td>
                  <td>
                    {i.restockable && left > 0 && (
                      <label className="check small"><input type="checkbox" checked={restock[i.id]} onChange={(e) => setRestock((r) => ({ ...r, [i.id]: e.target.checked }))} /> Yes</label>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="form cols">
        <div className="field">
          <label>Money goes back by</label>
          <div className="segmented" role="radiogroup">
            {[['CASH', 'Cash'], ['CARD', 'Card'], ['BANK', 'Bank transfer']].map(([v, l]) => (
              <label key={v}><input type="radio" name="method" checked={method === v} onChange={() => setMethod(v)} /> <span>{l}</span></label>
            ))}
          </div>
        </div>
        {method === 'CARD' && terminals.length > 0 && (
          <div className="field"><label htmlFor="terminal">Refunded on</label>
            <select id="terminal" value={terminalId} onChange={(e) => setTerminalId(e.target.value)}>
              <option value="">Choose the card machine</option>
              {terminals.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
          </div>
        )}
        {method !== 'CASH' && <div className="field"><label htmlFor="ref">Reference</label><input id="ref" value={reference} onChange={(e) => setReference(e.target.value)} placeholder="Optional" /></div>}
        <div className="field"><label htmlFor="rnote">Reason</label><input id="rnote" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional, for example wrong size" /></div>
      </div>

      {any && (
        <p className="pos-return-sum">
          Refund about <b>{rs(refund)}</b>
          {pointsBack > 0 && <>: {pts(pointsBack)} points back to the member and {rs(refund - pointsBack)} by {method === 'CASH' ? 'cash' : method === 'CARD' ? 'card' : 'transfer'}</>}.
          {hasMember && <> The member&rsquo;s spend and points go down with it.</>}
        </p>
      )}
      {error && <p className="flash err" role="alert">{error}</p>}
      <div className="actions">
        <button className="btn" type="submit" disabled={!any || busy || !canReturn}>{busy ? 'Saving' : 'Complete return'}</button>
        <Link className="btn ghost" href="/pos">Cancel</Link>
      </div>
    </form>
  );
}
