'use client';

import { useEffect, useRef, useState, useTransition } from 'react';
import { checkPhoneAction, joinAction, sendCodeAction, verifyCodeAction } from './actions';
import './join.css';

// Joining from the QR code on the Launch Arc invitation cards, on the customer's own phone:
// mobile → (already a member? say so) → 6-digit SMS code → name and agreement → their invitation.
// With an upcoming event, this is first of all the event registration; membership comes with it.
export default function JoinFlow({ privacyText, eventName, eventWhen = '' }) {
  const [step, setStep] = useState('phone'); // phone | member | code | details | welcome
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [welcome, setWelcome] = useState(null);
  const [resendIn, setResendIn] = useState(0);
  const [pending, start] = useTransition();
  const focusRef = useRef(null);

  useEffect(() => { focusRef.current?.focus(); }, [step]);
  useEffect(() => {
    if (resendIn <= 0) return undefined;
    const t = setTimeout(() => setResendIn(resendIn - 1), 1000);
    return () => clearTimeout(t);
  }, [resendIn]);

  const run = (fn) => start(async () => {
    setError('');
    try { await fn(); } catch { setError('No connection. Please try again.'); }
  });
  const handle = (r) => {
    if (r.error) { setError(r.error); if (r.restart) { setStep('phone'); setCode(''); } return; }
    if (r.go) { window.location.assign(r.go); return; }
    if (r.welcome) { setWelcome(r.welcome); setStep('welcome'); return; }
    if (r.details) { setStep('details'); return; }
  };

  const submitPhone = (e) => {
    e.preventDefault();
    run(async () => {
      const r = await checkPhoneAction(phone);
      if (r.error) { setError(r.error); return; }
      if (r.member) { setStep('member'); return; }
      setCode(''); setResendIn(30); setStep('code');
    });
  };
  const askCode = () => run(async () => {
    const r = await sendCodeAction(phone);
    if (r.error) { setError(r.error); return; }
    setCode(''); setResendIn(30); setStep('code');
  });
  const submitCode = (e) => {
    e.preventDefault();
    run(async () => handle(await verifyCodeAction(phone, code)));
  };
  const submitDetails = (e) => {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    run(async () => handle(await joinAction(data)));
  };
  const restart = () => { setStep('phone'); setCode(''); setError(''); };

  return (
    <section className="join" aria-live="polite">
      {step === 'phone' && (
        <form onSubmit={submitPhone} className="join-step">
          {eventName ? (
            <>
              <p className="join-kicker">Event registration</p>
              <h2 className="join-h">Register for {eventName}</h2>
              {eventWhen && <p className="join-when">{eventWhen}</p>}
              <p className="join-p">Registering also makes you a member of the Branded Gallery Dept. club: free, points on every purchase, and it follows your mobile number.</p>
            </>
          ) : (
            <>
              <h2 className="join-h">Join the members club</h2>
              <p className="join-p">Free, and it follows your mobile number, so there is nothing to carry.</p>
            </>
          )}
          <label className="join-label" htmlFor="join-phone">Your mobile number</label>
          <input ref={focusRef} id="join-phone" className="join-input" type="tel" inputMode="tel" autoComplete="tel" placeholder="077 123 4567" value={phone} onChange={(e) => setPhone(e.target.value)} required />
          <button className="join-btn" type="submit" disabled={pending || phone.replace(/\D/g, '').length < 9}>{pending ? 'One moment' : 'Continue'}</button>
        </form>
      )}

      {step === 'member' && (
        <div className="join-step">
          <h2 className="join-h" ref={focusRef} tabIndex={-1}>You are already registered.</h2>
          <p className="join-p">This number is already a Branded Gallery Dept. member.{eventName ? '' : ' Give it to our cashier each time you shop to earn points.'}</p>
          {eventName && (
            <>
              <p className="join-p">Get your {eventName} invitation and entry pass: we will text you a code, then open it.</p>
              <button className="join-btn" type="button" onClick={askCode} disabled={pending}>{pending ? 'Sending' : `Open my ${eventName} invitation`}</button>
            </>
          )}
          <button className="join-link" type="button" onClick={restart}>Use another number</button>
        </div>
      )}

      {step === 'code' && (
        <form onSubmit={submitCode} className="join-step">
          <h2 className="join-h">Enter the code</h2>
          <p className="join-p">We sent a 6-digit code by SMS to {phone}.</p>
          <label className="join-label" htmlFor="join-code">Code</label>
          <input ref={focusRef} id="join-code" className="join-input join-code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="••••••" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} required />
          <button className="join-btn" type="submit" disabled={pending || code.length !== 6}>{pending ? 'Checking' : 'Confirm'}</button>
          <div className="join-row">
            <button className="join-link" type="button" onClick={restart}>Change number</button>
            <button className="join-link" type="button" onClick={askCode} disabled={pending || resendIn > 0}>{resendIn > 0 ? `Send again in ${resendIn}s` : 'Send a new code'}</button>
          </div>
        </form>
      )}

      {step === 'details' && (
        <form onSubmit={submitDetails} className="join-step">
          <h2 className="join-h">{eventName ? `Your ${eventName} registration` : 'Almost there'}</h2>
          <label className="join-label" htmlFor="join-name">Your full name</label>
          <input ref={focusRef} id="join-name" name="fullName" className="join-input" autoComplete="name" maxLength={80} required />
          <label className="join-label" htmlFor="join-bday">Birthday <span>(optional, for a birthday greeting)</span></label>
          <input id="join-bday" name="birthday" className="join-input" type="date" max={new Date().toISOString().slice(0, 10)} />
          <label className="join-check">
            <input type="checkbox" name="consent" required />
            <span>{eventName ? 'I agree to register and join the members club' : 'I agree to join the members club'}</span>
          </label>
          <label className="join-check">
            <input type="checkbox" name="marketing" />
            <span>Send me drop and event news by SMS</span>
          </label>
          {privacyText && (
            <details className="join-privacy">
              <summary>How we use your details</summary>
              <p className="join-small">{privacyText}</p>
            </details>
          )}
          <button className="join-btn" type="submit" disabled={pending}>{pending ? 'Registering' : eventName ? 'Register' : 'Join'}</button>
        </form>
      )}

      {step === 'welcome' && welcome && (
        <div className="join-step">
          <h2 className="join-h" ref={focusRef} tabIndex={-1}>{welcome.already ? `You are already a member, ${welcome.firstName}.` : `Welcome, ${welcome.firstName}.`}</h2>
          <p className="join-number">{welcome.memberNo}</p>
          {welcome.tier && <p className="join-p">{welcome.tier} member</p>}
          <p className="join-p">Give your mobile number to our cashier each time you shop to earn points.</p>
        </div>
      )}

      {error && <p className="join-error" role="alert">{error}</p>}
    </section>
  );
}
