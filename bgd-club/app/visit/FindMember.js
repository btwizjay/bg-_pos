'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { searchMembers } from './actions';
import { useCustomerScreen, customerScreenEnabled, openCustomerScreen } from '../register/displayChannel';

// Step 1: one box for everything. The Zebra scanner types a ticket's member number and presses Enter,
// which finds the member and moves straight on. Typing shows matches as you go.
export default function FindMember({ initialQuery }) {
  const router = useRouter();
  const [text, setText] = useState(initialQuery);
  const [result, setResult] = useState({ matches: [], exact: null, searched: '' });
  const [going, setGoing] = useState(null);
  const ticket = useRef(0);
  const input = useRef(null);

  // Nothing about this customer is on the customer screen yet: it rests on Launch Arc.
  useCustomerScreen({ view: 'idle' });

  async function search(value) {
    const mine = ++ticket.current;
    const found = await searchMembers(value);
    if (mine === ticket.current) setResult({ ...found, searched: value });
    return found;
  }

  useEffect(() => {
    input.current?.focus();
    if (initialQuery) search(initialQuery);
  }, []);

  useEffect(() => {
    if (text.replace(/\W/g, '').length < 3) { ticket.current += 1; setResult({ matches: [], exact: null, searched: '' }); return undefined; }
    const t = setTimeout(() => search(text), 220);
    return () => clearTimeout(t);
  }, [text]);

  function go(id) {
    setGoing(id);
    // The customer sees their card as soon as they are found. Opened here, inside the tap or Enter.
    if (customerScreenEnabled()) openCustomerScreen();
    router.push(`/visit/${id}`);
  }

  async function onKeyDown(e) {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const found = await search(text);
    if (found.exact) go(found.exact);
  }

  const noMatch = result.searched && result.matches.length === 0;
  return (
    <div className="reg-step">
      <h1>Find the member.</h1>
      <p className="reg-lede">Scan the QR code on their member ticket, or ask for their mobile number.</p>
      <label className="reg-field visit-find">
        <span>Mobile, member number or name</span>
        <input
          ref={input}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKeyDown}
          autoComplete="off"
          inputMode="search"
          placeholder="077 123 4567 or BGD-0012"
          aria-describedby="visit-hint"
        />
        <small id="visit-hint">Keep this box selected and scan the ticket. It moves on by itself.</small>
      </label>

      {result.matches.length > 0 && (
        <ul className="visit-results" aria-label="Matching members">
          {result.matches.map((m) => (
            <li key={m.id}>
              <button type="button" onClick={() => go(m.id)} disabled={going !== null}>
                <span className="vr-no">{m.memberNo}</span>
                <span className="vr-name">{m.name}{m.founding && <i className="vr-founding">Founding</i>}</span>
                <span className="vr-phone">{m.phone}</span>
                <span className="vr-tier">{m.tier || 'No tier'}</span>
                <span className="vr-go" aria-hidden="true">{going === m.id ? 'Opening' : 'Open'}</span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {noMatch && (
        <div className="visit-none" role="status">
          <b>No member found for &ldquo;{result.searched}&rdquo;.</b> Check the number with the customer. If they are new, register them now.
          <Link href={`/register?phone=${encodeURIComponent(result.searched)}`}>Register them</Link>
        </div>
      )}
    </div>
  );
}
