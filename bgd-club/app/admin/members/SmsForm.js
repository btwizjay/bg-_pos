'use client';

import { useActionState, useEffect, useState } from 'react';
import { smsParts } from '@/lib/format';
import { sendMemberSms } from './actions';

// The "Send an SMS" box on a member's page, with a live count of characters and SMS credits.
export default function SmsForm({ memberId, phone, sender }) {
  const [state, action, pending] = useActionState(sendMemberSms, null);
  const [text, setText] = useState('');
  // Clear the box once Text.lk accepts the message; on a problem the text stays so it can be sent again.
  useEffect(() => { if (state?.ok) setText(''); }, [state]);
  const { parts, unicode } = smsParts(text);
  return (
    <form action={action} className="form">
      {state?.ok && <div className="flash" role="status">{state.ok}</div>}
      {state?.error && <div className="flash err" role="alert">{state.error}</div>}
      <input type="hidden" name="id" value={memberId} />
      <div className="field">
        <label htmlFor="sms-text">Message to {phone}</label>
        <textarea id="sms-text" name="text" maxLength={480} required value={text} onChange={(e) => setText(e.target.value)} placeholder="Hi, your order is ready to collect at Branded Gallery Dept." />
        <div className="hint">{text.length} characters, {text ? `${parts} SMS ${parts === 1 ? 'credit' : 'credits'}` : 'no SMS credits yet'}{unicode ? '. Sinhala, Tamil or emoji fit only 70 characters per SMS' : ''}. Sent from {sender} through Text.lk.</div>
      </div>
      <div className="actions"><button className="btn" type="submit" disabled={pending || !text.trim()}>{pending ? 'Sending' : 'Send SMS'}</button></div>
    </form>
  );
}
