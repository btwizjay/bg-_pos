'use client';

import { useActionState, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { normalizePhone, todayLK } from '@/lib/format';
import { registerMember, findMemberByPhone } from './actions';
import { useCustomerScreen, openCustomerScreen, customerScreenEnabled } from './displayChannel';
import CustomerScreenControls from './CustomerScreenControls';

const STEPS = [
  { no: '01', title: 'The customer', note: 'Name and mobile' },
  { no: '02', title: 'A little more', note: 'All optional' },
  { no: '03', title: 'Over to the customer', note: 'They agree and join' },
];

export default function RegisterFlow({ initialPhone, founding, foundingTier, isOwner, privacyText, userName }) {
  const [state, action, pending] = useActionState(registerMember, null);
  const [step, setStep] = useState(1);
  const [problem, setProblem] = useState('');
  const [existing, setExisting] = useState(null);
  const formRef = useRef(null);
  const lookup = useRef(0);
  // `answered` is set when the customer confirmed on the customer screen; ticking by hand clears it.
  const [answered, setAnswered] = useState(null);
  const [firstName, setFirstName] = useState('');
  const stepRef = useRef(step);
  stepRef.current = step;

  // The customer screen shows Launch Arc until step 3, then the agreement. A tap there ticks the boxes here.
  const screenConnected = useCustomerScreen(step === 3 ? { view: 'consent', firstName } : { view: 'idle' }, (msg) => {
    if (msg.type !== 'consent-answer' || stepRef.current !== 3 || !formRef.current) return;
    formRef.current.consent.checked = Boolean(msg.consent);
    formRef.current.marketing.checked = Boolean(msg.marketing);
    setAnswered({ marketing: Boolean(msg.marketing) });
    setProblem('');
  });

  // How the customer agreed, recorded with the member, worked out at the moment of joining:
  // 'display' (they confirmed on the customer screen), 'cashier' (it was on the customer screen and the
  // cashier ticked after asking) or 'screen' (no customer screen: this screen was turned round).
  const consentMethod = answered ? 'display' : screenConnected ? 'cashier' : 'screen';

  // Ticking by hand means the cashier recorded it.
  function onConsentTick() {
    setAnswered(null);
  }

  // A server-side problem reopens the step that needs fixing.
  useEffect(() => {
    if (state?.error) { setStep(state.step || 1); setProblem(state.error); }
  }, [state]);

  // Put the cursor in the first field of each step.
  useEffect(() => {
    formRef.current?.querySelector(`[data-step="${step}"] input:not([type=hidden]):not([type=checkbox])`)?.focus();
  }, [step]);

  async function checkPhone(value) {
    const ticket = ++lookup.current;
    setExisting(null);
    if (!normalizePhone(value)) return;
    const found = await findMemberByPhone(value);
    if (ticket === lookup.current) setExisting(found);
  }

  function next() {
    const form = formRef.current;
    if (step === 1) {
      if (form.fullName.value.trim().length < 2) return fail('Enter the customer’s full name.', form.fullName);
      if (!normalizePhone(form.phone.value)) return fail('Enter a valid mobile number, for example 077 123 4567. Overseas numbers start with +.', form.phone);
      if (existing) return fail('This mobile number already belongs to a member.', form.phone);
    }
    if (step === 2) {
      const email = form.email.value.trim();
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail('Check the email address.', form.email);
    }
    if (step === 2) {
      setFirstName(form.fullName.value.trim().split(/\s+/)[0] || '');
      // Step 3 is the customer's: bring the customer screen up for it. This runs inside the Continue press,
      // which the browser needs before it will open a window.
      // Checked now rather than on page load, so a screen set up a moment ago on this page counts.
      if (customerScreenEnabled()) openCustomerScreen();
    }
    setProblem('');
    setStep(step + 1);
  }

  function fail(message, field) {
    setProblem(message);
    field?.focus();
  }

  function onKeyDown(e) {
    // Enter moves forward through the steps instead of submitting early.
    if (e.key === 'Enter' && step < 3 && e.target.tagName !== 'TEXTAREA') { e.preventDefault(); next(); }
  }

  function onSubmit(e) {
    if (step < 3) { e.preventDefault(); next(); return; }
    if (!formRef.current.consent.checked) { e.preventDefault(); fail('The customer needs to agree before they can join.'); }
  }

  return (
    <main className="reg">
      <aside className="reg-side">
        <Link href="/admin" className="reg-logo" aria-label="Back to the console"><img src="/brand/bgd-logo-dark.png" alt="Branded Gallery Dept." /></Link>
        <ol className="reg-steps">
          {STEPS.map((s, i) => (
            <li key={s.no} className={i + 1 === step ? 'on' : i + 1 < step ? 'done' : ''}>
              <span className="reg-no">{s.no}</span>
              <span><b>{s.title}</b><small>{s.note}</small></span>
            </li>
          ))}
        </ol>
        {founding && <p className="reg-founding"><i /> Founding window open. New members start at {foundingTier || 'the founding tier'}.</p>}
        <CustomerScreenControls variant="reg" />
        <div className="reg-side-foot">
          <span>{userName}</span>
          <Link href="/admin">Back to the console</Link>
        </div>
      </aside>

      <section className={`reg-main${step === 3 && !screenConnected ? ' turned' : ''}`}>
        <div className="reg-count">Step {STEPS[step - 1].no} of 03</div>
        <form ref={formRef} action={action} onSubmit={onSubmit} onKeyDown={onKeyDown} noValidate>
          <div data-step="1" hidden={step !== 1} className="reg-step">
            <h1>The customer.</h1>
            <p className="reg-lede">Ask for their name and mobile number.</p>
            <label className="reg-field">
              <span>Full name</span>
              <input name="fullName" autoComplete="off" autoCapitalize="words" placeholder="Nimal Perera" />
            </label>
            <label className="reg-field">
              <span>Mobile number</span>
              <input name="phone" type="tel" inputMode="tel" autoComplete="off" defaultValue={initialPhone} placeholder="077 123 4567" onChange={(e) => checkPhone(e.target.value)} />
              <small>Their membership is linked to this number. Overseas numbers start with +.</small>
            </label>
            {existing && (
              <div className="reg-existing" role="status">
                <b>Already a member.</b> {existing.name}, {existing.memberNo}{existing.tier ? `, ${existing.tier}` : ''}.
                <Link href={`/admin/counter?id=${existing.id}`}>Open at the counter</Link>
              </div>
            )}
          </div>

          <div data-step="2" hidden={step !== 2} className="reg-step">
            <h1>A little more.</h1>
            <p className="reg-lede">All optional. A birthday lets the team mark the day.</p>
            <div className="reg-grid">
              <label className="reg-field"><span>Email</span><input name="email" type="email" inputMode="email" autoComplete="off" placeholder="name@example.com" /></label>
              <label className="reg-field"><span>Birthday</span><input name="birthday" type="date" max={todayLK()} /></label>
              <label className="reg-field"><span>Home town</span><input name="city" autoComplete="off" placeholder="Gampaha" /></label>
            </div>
            <label className="reg-field">
              <span>Notes for the team</span>
              <textarea name="notes" rows={2} placeholder="Sizes, fit, brands they love" />
            </label>
            {isOwner && (
              <label className="reg-check small">
                <input type="hidden" name="foundingChoice" value="1" />
                <input type="checkbox" name="founding" defaultChecked={founding} />
                <span>Founding member {founding ? '(the founding window is open)' : '(outside the founding window)'}</span>
              </label>
            )}
          </div>

          <div data-step="3" hidden={step !== 3} className="reg-step">
            <input type="hidden" name="consentMethod" value={consentMethod} />
            {screenConnected ? (
              <p className={`reg-turn${answered ? ' done' : ''}`} role="status">
                {answered
                  ? `The customer agreed on their screen${answered.marketing ? ', with SMS updates' : ''}.`
                  : 'On the customer screen. Not touch? Ask them and tick for them.'}
              </p>
            ) : (
              <p className="reg-turn">Turn the screen to the customer.</p>
            )}
            <h1>Join the members club.</h1>
            <p className="reg-lede">Membership is free. It follows your mobile number, so there is nothing to carry.</p>
            <label className="reg-choice">
              <input type="checkbox" name="consent" onChange={onConsentTick} />
              <span>
                <b>I agree to join.</b>
                <small>Branded Gallery Dept. keeps my details to run my membership.</small>
              </span>
            </label>
            <label className="reg-choice">
              <input type="checkbox" name="marketing" onChange={onConsentTick} />
              <span>
                <b>Send me Transmissions by SMS.</b>
                <small>Drop alerts and event invitations. No more than one a week outside drop days.</small>
              </span>
            </label>
            {privacyText && <p className="reg-privacy">{privacyText}</p>}
          </div>

          {problem && <p className="reg-error" role="alert">{problem}</p>}

          <div className="reg-actions">
            {step > 1 && <button type="button" className="reg-back" onClick={() => { setProblem(''); setStep(step - 1); }}>Back</button>}
            {/* Separate keys, so the Continue click that opens step 3 can never land on the Join button and submit early. */}
            {step < 3 ? (
              <button key="continue" type="button" className="reg-next" onClick={next} disabled={step === 1 && !!existing}>Continue</button>
            ) : (
              <button key="join" type="submit" className="reg-next" disabled={pending}>{pending ? 'Joining' : 'Join'}</button>
            )}
          </div>
        </form>
      </section>
    </main>
  );
}
