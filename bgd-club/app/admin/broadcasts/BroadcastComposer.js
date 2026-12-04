'use client';

import { useState } from 'react';
import { useFormStatus } from 'react-dom';
import { fillTemplate, smsParts, pts } from '@/lib/format';
import { createBroadcastAction } from './actions';

// Text.lk's highest rate per SMS, so the estimate never comes in under the real cost.
const RS_PER_SMS = 0.84;

function SendButton({ recipients, disabled }) {
  const { pending } = useFormStatus();
  return <button className="btn" type="submit" disabled={disabled || pending}>{pending ? 'Queuing' : `Send to ${pts(recipients)} ${recipients === 1 ? 'member' : 'members'}`}</button>;
}

// Writing a broadcast: the message with a live preview, the SMS credits and cost, and the typed confirmation.
// With an event (an invitation), {link} becomes each member's personal invitation link; linkSample is a link
// of the real length, so the preview and the SMS count match what members receive.
export default function BroadcastComposer({ recipients, tier, founding, event = '', linkSample = '', defaultBody }) {
  const [body, setBody] = useState(defaultBody);
  const sample = fillTemplate(body, { first_name: 'Amaya', points: '1,250', link: linkSample });
  const { parts, unicode } = smsParts(fillTemplate(body, { first_name: 'Example1', points: '12,500', link: linkSample }));
  const credits = parts * recipients;
  const missingLink = Boolean(event) && !body.includes('{link}');
  return (
    <form action={createBroadcastAction} className="form">
      <input type="hidden" name="tier" value={tier} />
      <input type="hidden" name="founding" value={founding} />
      <input type="hidden" name="event" value={event} />
      <div className="field">
        <label htmlFor="body">Message</label>
        <textarea id="body" name="body" maxLength={480} required value={body} onChange={(e) => setBody(e.target.value)} />
        <div className="hint">{'{first_name}'} becomes each member&apos;s first name and {'{points}'} their points balance{event ? <>, and <b>{'{link}'}</b> their personal invitation link</> : ''}. {body.length} characters, about {parts} SMS {parts === 1 ? 'credit' : 'credits'} per member{unicode ? ' (Sinhala, Tamil or emoji fit only 70 characters per SMS)' : ''}. {event ? 'Members can stop SMS updates with one tap on their invitation.' : <>Keep a way to stop, for example &ldquo;To stop these SMS, tell our cashier.&rdquo;</>}</div>
        {missingLink && <div className="hint" style={{ color: 'var(--red)' }}>Put {'{link}'} in the message, or members will not get their invitation.</div>}
      </div>
      <div className="field">
        <label>Preview for Amaya, with 1,250 points</label>
        <p className="small" style={{ margin: 0, padding: '10px 12px', border: '1px solid var(--limestone)', background: 'var(--white)', whiteSpace: 'pre-wrap' }}>{sample || ' '}</p>
      </div>
      <p className="small" style={{ margin: 0 }}><b>{pts(recipients)} {recipients === 1 ? 'member' : 'members'}</b> × {parts} {parts === 1 ? 'credit' : 'credits'} = about <b>{pts(credits)} SMS credits</b>, up to Rs {pts(Math.ceil(credits * RS_PER_SMS))}.</p>
      <div className="field" style={{ maxWidth: 320 }}>
        <label htmlFor="confirm">Type {recipients} to confirm</label>
        <input id="confirm" name="confirm" inputMode="numeric" autoComplete="off" required />
      </div>
      <div className="actions"><SendButton recipients={recipients} disabled={!body.trim() || recipients === 0 || missingLink} /></div>
    </form>
  );
}
