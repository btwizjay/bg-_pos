'use client';

import { useActionState, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { rs } from '@/lib/format';
import { recordVisit } from '../actions';

// The bill: purchase or refund, the amount in rupees, and an optional bill number.
export default function RecordBill({ memberId, spend }) {
  const [state, action, pending] = useActionState(recordVisit, null);
  const [kind, setKind] = useState('purchase');
  const amount = useRef(null);
  useEffect(() => { amount.current?.focus(); }, []);

  return (
    <form action={action} className="vs-bill" noValidate>
      <input type="hidden" name="id" value={memberId} />
      <div className="segmented" role="radiogroup" aria-label="Type">
        <label><input type="radio" name="kind" value="purchase" checked={kind === 'purchase'} onChange={() => setKind('purchase')} /> <span>Purchase</span></label>
        <label><input type="radio" name="kind" value="refund" checked={kind === 'refund'} onChange={() => setKind('refund')} /> <span>Refund</span></label>
      </div>
      <div className="reg-grid">
        <label className="reg-field vs-amount">
          <span>{kind === 'refund' ? 'Refund amount (Rs)' : 'Bill amount (Rs)'}</span>
          <input ref={amount} name="amount" inputMode="numeric" autoComplete="off" placeholder="25,000" />
          {kind === 'refund' && <small>Up to {rs(spend)}, the member&rsquo;s recorded spend.</small>}
        </label>
        <label className="reg-field">
          <span>Bill number or note</span>
          <input name="note" autoComplete="off" placeholder="Optional" />
        </label>
      </div>
      {state?.error && <p className="reg-error" role="alert">{state.error}</p>}
      <div className="reg-actions">
        <Link className="reg-back" href="/visit">Back</Link>
        <button type="submit" className="reg-next" disabled={pending}>{pending ? 'Recording' : kind === 'refund' ? 'Record refund' : 'Record'}</button>
      </div>
    </form>
  );
}
