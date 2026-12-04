'use client';

import { useActionState, useState } from 'react';
import { pts } from '@/lib/format';
import { spendPoints } from './points-actions';

// Spending points at the counter: the cashier enters the points, the member gets a code by SMS and reads it
// out, and the cashier types it in. This is for bills recorded by hand; at the Point of sale (/pos) points are
// a way to pay, spent with the bill itself. Used on the member page and Counter (variant "console") and in the returning
// member flow (variant "visit").
function Steps({ memberId, balance, variant, onRestart }) {
  const [state, action, pending] = useActionState(spendPoints, null);
  const visit = variant === 'visit';
  const field = (label, input) => visit
    ? <label className="reg-field"><span>{label}</span>{input}</label>
    : <div className="field"><label>{label}</label>{input}</div>;
  const button = (text, busy) => <button type="submit" className={visit ? 'reg-next' : 'btn'} disabled={pending}>{pending ? busy : text}</button>;
  const error = state?.error && <p className={visit ? 'reg-error' : 'flash err'} role="alert">{state.error}</p>;

  if (state?.done) {
    return (
      <div className="points-done" role="status">
        <b>Rs {pts(state.done.points)} discount approved.</b>
        <span>Take Rs {pts(state.done.points)} off the bill, then record the amount the member paid. New balance: {pts(state.done.balance)} points.</span>
        <button type="button" className={visit ? 'reg-back' : 'btn ghost small'} onClick={onRestart}>Done</button>
      </div>
    );
  }
  if (state?.codeId) {
    return (
      <form action={action} className={visit ? 'points-form' : 'form'}>
        <input type="hidden" name="id" value={memberId} />
        <input type="hidden" name="step" value="confirm" />
        <input type="hidden" name="codeId" value={state.codeId} />
        <p className="small" style={{ margin: 0 }}>A code for {pts(state.points)} points is on its way to the member&rsquo;s phone. Ask them to read it out.</p>
        {field('Code from the member', <input name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="123456" autoFocus required />)}
        {error}
        <div className="actions">
          {button(`Use ${pts(state.points)} points`, 'Checking')}
          <button type="button" className={visit ? 'reg-back' : 'btn ghost'} onClick={onRestart}>Start again</button>
        </div>
      </form>
    );
  }
  return (
    <form action={action} className={visit ? 'points-form' : 'form'}>
      <input type="hidden" name="id" value={memberId} />
      <input type="hidden" name="step" value="send" />
      {field('Points to use (1 point = Rs 1)', <input name="points" inputMode="numeric" defaultValue={state?.points || balance} required />)}
      {error}
      <div className="actions">{button('Send code to member', 'Sending')}</div>
    </form>
  );
}

export default function UsePoints({ memberId, balance, min, variant = 'console' }) {
  const [round, setRound] = useState(0);
  if (balance < min) {
    return <p className="small muted" style={{ margin: 0 }}>Points can be used once the balance reaches {pts(min)}. {balance > 0 ? `${pts(min - balance)} to go.` : ''}</p>;
  }
  // A new key starts the steps again from the beginning.
  return <Steps key={round} memberId={memberId} balance={balance} variant={variant} onRestart={() => setRound((r) => r + 1)} />;
}
