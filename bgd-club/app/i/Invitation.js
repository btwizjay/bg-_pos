'use client';

import { useEffect, useRef, useState, useTransition } from 'react';
import TagBackground from '../join/TagBackground';
import { rsvpAction, stopSmsAction } from './[token]/actions';
import './invitation.css';

// The personal invitation. A kraft envelope addressed to the member, closed with a wax seal stamped with the
// B mark. Pressing the seal splits it along the B's diagonal cut, the flap opens, the card rises out and lands
// as the full invitation: their name, Launch Arc, the date, their answer and, once they say yes, their entry pass.
//
// Stages: sealed → breaking → opening → rising → leaving → open.
const AFTER = { breaking: 420, opening: 700, rising: 950, leaving: 800 };
const NEXT = { breaking: 'opening', opening: 'rising', rising: 'leaving', leaving: 'open' };
const ENVELOPE_STAGES = ['sealed', 'breaking', 'opening', 'rising', 'leaving'];

// The wax: a softly uneven rim, as pressed wax spreads, so it never looks like a perfect circle.
const WAX = (() => {
  const pts = [];
  for (let i = 0; i < 96; i++) {
    const a = (i / 96) * Math.PI * 2;
    const r = 45 + 1.6 * Math.sin(a * 7 + 0.4) + 1.1 * Math.sin(a * 12 + 2.1) + 0.7 * Math.sin(a * 19);
    pts.push(`${(50 + Math.cos(a) * r).toFixed(2)},${(50 + Math.sin(a) * r).toFixed(2)}`);
  }
  return `M${pts.join('L')}Z`;
})();

function Seal({ id }) {
  return (
    <svg viewBox="0 0 100 100" aria-hidden="true">
      <defs>
        <radialGradient id={`${id}-light`} cx="34%" cy="28%" r="75%">
          <stop offset="0" stopColor="#fff" stopOpacity=".28" />
          <stop offset=".45" stopColor="#fff" stopOpacity="0" />
          <stop offset="1" stopColor="#000" stopOpacity=".38" />
        </radialGradient>
        <filter id={`${id}-emboss`} x="-20%" y="-20%" width="140%" height="140%">
          <feOffset in="SourceAlpha" dx="-.7" dy="-.7" result="up" />
          <feFlood floodColor="#FFB4A6" floodOpacity=".35" />
          <feComposite in2="up" operator="in" result="hi" />
          <feOffset in="SourceAlpha" dx=".9" dy=".9" result="down" />
          <feFlood floodColor="#000" floodOpacity=".55" />
          <feComposite in2="down" operator="in" result="lo" />
          <feMerge><feMergeNode in="hi" /><feMergeNode in="lo" /><feMergeNode in="SourceGraphic" /></feMerge>
        </filter>
        {/* The real B mark (bgd-mark-dark.png) turned into wax: its red and white parts become the raised stamp,
            its black ground (and the cut between triangle and B) drops away. R channel → alpha does exactly that. */}
        <filter id={`${id}-mark`} x="0" y="0" width="100%" height="100%" colorInterpolationFilters="sRGB">
          <feColorMatrix type="matrix" values="0 0 0 0 .66  0 0 0 0 .15  0 0 0 0 .11  1.25 0 0 0 -.15" />
        </filter>
        {/* Only the red triangle (red minus green), a shade brighter, like the red half of the logo. */}
        <filter id={`${id}-tri`} x="0" y="0" width="100%" height="100%" colorInterpolationFilters="sRGB">
          <feColorMatrix type="matrix" values="0 0 0 0 .78  0 0 0 0 .22  0 0 0 0 .17  1.3 -1.3 0 0 0" />
        </filter>
      </defs>
      <path d={WAX} fill="#801611" />
      {/* The pressed well: a dark ring and a darker floor, so the stamp reads as pushed into the wax. */}
      <circle cx="50" cy="50" r="33" fill="#6A110D" />
      <circle cx="50" cy="50" r="33" fill="none" stroke="#000" strokeOpacity=".35" strokeWidth="2.4" />
      <circle cx="50.8" cy="50.8" r="34.2" fill="none" stroke="#FFB4A6" strokeOpacity=".22" strokeWidth=".9" />
      {/* The B mark, raised out of the well. */}
      <g filter={`url(#${id}-emboss)`}>
        <image href="/brand/bgd-mark-dark.png" x="28" y="28" width="44" height="44" filter={`url(#${id}-mark)`} />
        <image href="/brand/bgd-mark-dark.png" x="28" y="28" width="44" height="44" filter={`url(#${id}-tri)`} />
      </g>
      <path d={WAX} fill={`url(#${id}-light)`} />
    </svg>
  );
}

function Envelope({ stage, firstName, fullName, memberNo, eventName, onOpen }) {
  const sealed = stage === 'sealed';
  return (
    <div className="inv-scene" aria-hidden={!sealed}>
      <img className="inv-logo" src="/brand/bgd-logo-dark.png" alt="Branded Gallery Dept." />
      <div className="env-in">
        <div className="env-float">
          <div className="env" onClick={sealed ? onOpen : undefined}>
            <div className="env-back" />
            <div className="env-peek">
              <p className="peek-name">{firstName},</p>
              <p className="peek-invited">you are invited to</p>
              <p className="peek-title launch-arc-face">{eventName.toUpperCase()}</p>
            </div>
            <div className="env-front">
              <div className="env-to">
                <span className="env-to-label">For</span>
                <span className="env-to-name">{fullName}</span>
                <span className="env-to-no">{memberNo}</span>
              </div>
            </div>
            <div className="env-flap" />
            <button type="button" className="seal" onClick={(e) => { e.stopPropagation(); onOpen(); }} disabled={!sealed} aria-label={`Break the seal and open your invitation to ${eventName}`}>
              <span className="seal-half seal-a"><Seal id="seal-a" /></span>
              <span className="seal-half seal-b"><Seal id="seal-b" /></span>
            </button>
          </div>
        </div>
      </div>
      <p className="inv-hint">Press the seal to open</p>
    </div>
  );
}

function Card(p) {
  // Kept to the invitation itself: name, event, host, date, line. The venue is on Directions and in the calendar.
  const { firstName, eventName, day, weekday, time, tagline, details, rsvp, over, preview, onAnswer, pending, error } = p;
  const step = (i) => ({ style: { '--i': i } });
  const glitch = (delay, text) => ({ className: 'glitch', style: { '--d': `${delay}s` }, 'data-text': text });
  const title = eventName.toUpperCase();
  return (
    <article className="inv-card" aria-labelledby="inv-title">
      <p className="ic-name ic-step" {...step(1)}>{firstName},</p>
      <p className="ic-invited ic-step" {...step(2)}>you are invited to</p>
      <h1 id="inv-title" className="ic-title launch-arc-face"><span {...glitch(0.55, title)}>{title}</span></h1>
      <p className="ic-by ic-step" {...step(4)}><span>by</span><img src="/brand/bgd-logo-mono.png" alt="Branded Gallery Dept." /></p>
      <hr className="ic-rule ic-step" {...step(5)} />
      <p className="ic-day ic-step" {...step(6)}>{day}</p>
      <p className="ic-time ic-step" {...step(7)}>{weekday} · {time} onwards</p>
      {tagline && <p className="ic-tagline ic-step" {...step(8)}>{tagline}</p>}
      {details && <p className="ic-details ic-step" {...step(9)}>{details}</p>}
      <div className="ic-rsvp ic-step" {...step(10)} aria-live="polite">
        {over ? (
          <p className="ic-answer">{eventName} has happened. Thank you for being part of it, {firstName}.</p>
        ) : rsvp === 'YES' ? (
          <>
            <p className="ic-answer"><em>Wonderful.</em> See you on the {day.split(' ')[0]}, {firstName}.</p>
            <button type="button" className="ic-link" onClick={() => onAnswer('NO')} disabled={pending}>I can no longer make it</button>
          </>
        ) : rsvp === 'NO' ? (
          <>
            <p className="ic-answer">We will miss you, {firstName}.</p>
            <button type="button" className="ic-link" onClick={() => onAnswer('YES')} disabled={pending}>Changed your mind? I will be there</button>
          </>
        ) : (
          <>
            <button type="button" className="ic-btn" onClick={() => onAnswer('YES')} disabled={pending}>I will be there</button>
            <button type="button" className="ic-link" onClick={() => onAnswer('NO')} disabled={pending}>I cannot make it</button>
          </>
        )}
        {error && <p className="ic-error" role="alert">{error}</p>}
        {preview && <p className="ic-error">Preview: answers here are not saved.</p>}
      </div>
    </article>
  );
}

export default function Invitation(props) {
  const { token, preview, firstName, fullName, memberNo, eventName, mapUrl, optedIn, opened, qr } = props;
  const [stage, setStage] = useState(opened ? 'open' : 'sealed');
  const [rsvp, setRsvp] = useState(props.rsvp);
  const [error, setError] = useState('');
  const [pending, startTransition] = useTransition();
  const [stop, setStop] = useState(optedIn ? 'ask' : 'none'); // ask → confirm → done
  const timer = useRef(null);
  const passRef = useRef(null);

  // Each stage leads to the next on its own once the seal is broken.
  useEffect(() => {
    if (!NEXT[stage]) return undefined;
    timer.current = setTimeout(() => setStage(NEXT[stage]), AFTER[stage]);
    return () => clearTimeout(timer.current);
  }, [stage]);

  const openEnvelope = () => {
    if (stage !== 'sealed') return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) { setStage('open'); return; }
    navigator.vibrate?.(18);
    setStage('breaking');
  };

  const answer = (value) => {
    setError('');
    const before = rsvp;
    setRsvp(value); // shows at once; put back if the server refuses
    if (value === 'YES') setTimeout(() => passRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 500);
    if (preview) return;
    startTransition(async () => {
      const r = await rsvpAction(token, value).catch(() => ({ error: 'No connection. Please try again.' }));
      if (r.error) { setRsvp(before); setError(r.error); }
    });
  };

  const stopSms = () => {
    if (stop === 'ask') { setStop('confirm'); return; }
    if (preview) { setStop('done'); return; }
    startTransition(async () => {
      const r = await stopSmsAction(token).catch(() => ({ error: 'No connection. Please try again.' }));
      if (r.error) setError(r.error); else setStop('done');
    });
  };

  const showEnvelope = ENVELOPE_STAGES.includes(stage);
  const showCard = stage === 'leaving' || stage === 'open';
  const calendar = preview ? null : `/i/${token}/calendar`;

  return (
    <main className="inv" data-stage={stage}>
      <div className="inv-bg"><TagBackground quiet /></div>
      {preview && <div className="inv-preview">Preview, as Amaya sees it. Nothing here is saved.</div>}
      {showEnvelope && <Envelope stage={stage} firstName={firstName} fullName={fullName} memberNo={memberNo} eventName={eventName} onOpen={openEnvelope} />}
      {showCard && (
        <div className="inv-open">
          <Card {...props} rsvp={rsvp} onAnswer={answer} pending={pending} error={error} />

          {rsvp === 'YES' && !props.over && (
            <section className="inv-pass" ref={passRef} aria-label="Your entry pass">
              <p className="pass-label">Your entry pass</p>
              {/* The QR code is generated on the server by the qrcode package from the member number. */}
              <div className="pass-qr" dangerouslySetInnerHTML={{ __html: qr }} />
              <p className="pass-name">{fullName}</p>
              <p className="pass-no">{memberNo}</p>
              <p className="pass-note">Show this at the door.</p>
            </section>
          )}

          {!props.over && (
            <div className="inv-actions">
              {calendar ? <a className="inv-chip" href={calendar}>Add to calendar</a> : <span className="inv-chip">Add to calendar</span>}
              {mapUrl && <a className="inv-chip" href={mapUrl} target="_blank" rel="noreferrer">Directions</a>}
            </div>
          )}

          <footer className="inv-foot">
            <button type="button" className="inv-again" onClick={() => { window.scrollTo(0, 0); setStage('sealed'); }}>Open the envelope again</button>
            {stop === 'ask' && <button type="button" className="inv-stop" onClick={stopSms}>Stop SMS updates</button>}
            {stop === 'confirm' && (
              <p className="inv-stop-confirm">
                No more SMS about drops and events?{' '}
                <button type="button" className="inv-stop" onClick={stopSms} disabled={pending}>Yes, stop them</button>{' '}
                <button type="button" className="inv-stop" onClick={() => setStop('ask')}>Keep them</button>
              </p>
            )}
            {stop === 'done' && <p className="inv-stop-confirm">Done. We will not send you SMS updates. Your invitation still works, and our cashier can switch them back on.</p>}
          </footer>
        </div>
      )}
    </main>
  );
}
