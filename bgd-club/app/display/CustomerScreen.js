'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import LaunchArcHero from '../join/LaunchArcHero';
import TagBackground from '../join/TagBackground';
import WelcomeCard from '../register/WelcomeCard';
import { DISPLAY_CHANNEL, PING_MS } from '../register/displayChannel';
import { rs, pts } from '@/lib/format';

const CARD_SECONDS = 15;          // the member card shows this long, then the screen rests on Launch Arc again
const CASHIER_GONE_MS = PING_MS * 3.5; // no word from the cashier's window for this long: back to Launch Arc

// Customer displays come in many sizes and nobody can scroll one, so the agreement and the card are scaled
// down, never up, until they fit the screen.
function FitToScreen({ children, watch }) {
  const outer = useRef(null);
  const inner = useRef(null);
  const [scale, setScale] = useState(1);
  useLayoutEffect(() => {
    const fit = () => {
      if (!outer.current || !inner.current) return;
      const room = outer.current.clientHeight;
      const need = inner.current.scrollHeight;
      setScale(need > room ? Math.max(0.5, room / need) : 1);
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(outer.current);
    ro.observe(inner.current);
    return () => ro.disconnect();
  }, [watch]);
  return (
    <div ref={outer} className="cs-fit">
      <div ref={inner} className="cs-fit-inner" style={{ transform: scale < 1 ? `scale(${scale})` : undefined }}>{children}</div>
    </div>
  );
}

const SETUP_NOTE_SECONDS = 6; // the "customer screen is set up" note shows this long

// The bill as the customer sees it while the cashier scans: the latest lines (newest at the bottom, always in
// view), the member's name and points, and what there is to pay.
function BillView({ bill }) {
  const list = useRef(null);
  useLayoutEffect(() => { if (list.current) list.current.scrollTop = list.current.scrollHeight; }, [bill.lines?.length, bill.total]);
  return (
    <main className="cs-bill">
      <header className="cs-bill-head">
        <img className="cs-logo" src="/brand/bgd-logo-dark.png" alt="Branded Gallery Dept." />
        {bill.member && (
          <p className="cs-bill-member">
            <span>Welcome back, {bill.member.firstName}</span>
            <small>{bill.member.tier ? `${bill.member.tier} · ` : ''}{pts(bill.member.points)} points</small>
          </p>
        )}
      </header>
      <ol className="cs-bill-lines" ref={list}>
        {(bill.lines || []).map((l, i) => (
          <li key={i}>
            <span className="cs-bill-name">{l.label}<small>{l.qty} × {rs(l.price)}{l.discount > 0 ? `, ${rs(l.discount)} off` : ''}</small></span>
            <span className="cs-bill-amt">{rs(l.total)}</span>
          </li>
        ))}
        {(!bill.lines || bill.lines.length === 0) && <li className="cs-bill-wait">Your items will appear here.</li>}
      </ol>
      <footer className="cs-bill-foot">
        <dl>
          <div><dt>{bill.items} {bill.items === 1 ? 'item' : 'items'}</dt><dd>{rs(bill.subtotal)}</dd></div>
          {bill.discount > 0 && <div><dt>You save</dt><dd>−{rs(bill.discount)}</dd></div>}
          {bill.points > 0 && <div><dt>Points</dt><dd>−{rs(bill.points)}</dd></div>}
        </dl>
        <p className="cs-bill-total"><span>To pay</span><b>{rs(bill.due)}</b></p>
      </footer>
    </main>
  );
}

// Follows the cashier's windows. When no transaction is going on it rests on Launch Arc.
// Registration: the agreement at step 3, then the member card for 15 seconds. Point of sale: the bill line by
// line as it is scanned, then "Thank you" with the change and points for 15 seconds. Then Launch Arc again.
// The cashier's Turn off closes it; Turn on, the first scan at the till, or step 3 of the next registration,
// opens it again. Opened by the console it goes full screen by itself (with the POS Edge
// settings); opened by hand it needs one key press.
export default function CustomerScreen({ heading, eventLine, message, privacyText, setup }) {
  const [view, setView] = useState({ view: 'idle' });
  const [answer, setAnswer] = useState({ consent: false, marketing: false, sent: false });
  const [fullscreen, setFullscreen] = useState(true);
  const [mode, setMode] = useState(null); // 'auto' | 'manual', known once in the browser
  const channel = useRef(null);
  const lastCashier = useRef(0);
  const [setupNote, setSetupNote] = useState(Boolean(setup));

  useEffect(() => { setMode(window.opener ? 'auto' : 'manual'); }, []);

  // Automatic: go full screen straight away (Edge allows this once the POS setting is in place; see README),
  // then hand the keyboard back to the cashier's window.
  useEffect(() => {
    if (mode !== 'auto') return;
    document.documentElement.requestFullscreen?.()
      .then(() => { try { window.opener?.focus(); } catch { /* the cashier can tap their screen */ } })
      .catch(() => {});
  }, [mode]);

  // The setup note goes after a few seconds; the screen stays, resting on Launch Arc.
  useEffect(() => {
    if (!setupNote) return undefined;
    const t = setTimeout(() => setSetupNote(false), SETUP_NOTE_SECONDS * 1000);
    return () => clearTimeout(t);
  }, [setupNote]);

  // Any key makes this window full screen: with no mouse or touch on the customer display, the cashier
  // moves it there (Windows + Shift + arrow) and presses Enter.
  useEffect(() => {
    const onKey = () => { if (!document.fullscreenElement) document.documentElement.requestFullscreen?.().catch(() => {}); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return undefined;
    const ch = new BroadcastChannel(DISPLAY_CHANNEL);
    channel.current = ch;
    ch.onmessage = (e) => {
      const msg = e.data || {};
      if (msg.type === 'cashier-ping' || msg.type === 'show') lastCashier.current = Date.now();
      if (msg.type === 'close') {
        // Turn off: give the display back (for example to another program). A window opened by the console closes; one opened
        // by hand cannot close itself, so it goes black instead.
        ch.postMessage({ type: 'screen-closed' });
        window.close();
        setView({ view: 'off' });
        return;
      }
      if (msg.type === 'show') {
        // Answer at once, so a cashier page that has just opened knows this screen is here.
        ch.postMessage({ type: 'screen-ping' });
        setView((current) => {
          // A new agreement starts with nothing ticked.
          if (msg.view === 'consent' && current.view !== 'consent') setAnswer({ consent: false, marketing: false, sent: false });
          return msg;
        });
      }
    };
    ch.postMessage({ type: 'hello' });
    const ping = setInterval(() => ch.postMessage({ type: 'screen-ping' }), PING_MS);
    // If the cashier's window closes or moves on to the console, don't leave the agreement or a card on show.
    const watch = setInterval(() => {
      if (Date.now() - lastCashier.current > CASHIER_GONE_MS) setView((v) => (v.view === 'idle' ? v : { view: 'idle' }));
    }, 1000);
    return () => { clearInterval(ping); clearInterval(watch); ch.close(); };
  }, []);

  // The card, and the "Thank you" after a bill, rest on screen for a while, then Launch Arc returns.
  useEffect(() => {
    if (view.view !== 'card' && view.view !== 'paid') return undefined;
    const t = setTimeout(() => setView({ view: 'idle' }), CARD_SECONDS * 1000);
    return () => clearTimeout(t);
  }, [view]);

  // Until the window is full screen (a click here, or F11), a small setup hint shows. F11 does not set
  // document.fullscreenElement, so a window that covers its whole screen also counts.
  useEffect(() => {
    const update = () => setFullscreen(Boolean(document.fullscreenElement)
      || (window.innerWidth >= window.screen.width - 2 && window.innerHeight >= window.screen.height - 2));
    update();
    document.addEventListener('fullscreenchange', update);
    window.addEventListener('resize', update);
    return () => { document.removeEventListener('fullscreenchange', update); window.removeEventListener('resize', update); };
  }, []);
  const goFullscreen = () => { if (!document.fullscreenElement) document.documentElement.requestFullscreen?.().catch(() => {}); };

  function confirm() {
    if (!answer.consent) return;
    channel.current?.postMessage({ type: 'consent-answer', consent: true, marketing: answer.marketing });
    setAnswer((a) => ({ ...a, sent: true }));
  }

  return (
    <div className="cs" onClick={fullscreen ? undefined : goFullscreen}>
      {/* Resting: Launch Arc, whenever no registration is on. ('off' stays black: turned off, but opened by hand.) */}
      {mode && view.view === 'idle' && <LaunchArcHero heading={heading} eventLine={eventLine} message={message} />}

      {view.view === 'consent' && (
        <main className="cs-consent">
          <FitToScreen watch={answer.sent}>
          <img className="cs-logo" src="/brand/bgd-logo-dark.png" alt="Branded Gallery Dept." />
          <div className="cs-panel">
            <p className="eyebrow">{view.firstName ? `Welcome, ${view.firstName}` : 'Branded Gallery Dept. Members'}</p>
            <h1>Join the members club.</h1>
            <p className="cs-lede">Membership is free. It follows your mobile number, so there is nothing to carry.</p>
            {answer.sent ? (
              <p className="cs-thanks">Thank you. Your cashier will finish your membership.</p>
            ) : (
              <>
                <label className="cs-choice">
                  <input type="checkbox" checked={answer.consent} onChange={(e) => setAnswer((a) => ({ ...a, consent: e.target.checked }))} />
                  <span><b>I agree to join.</b><small>Branded Gallery Dept. keeps my details to run my membership.</small></span>
                </label>
                <label className="cs-choice">
                  <input type="checkbox" checked={answer.marketing} onChange={(e) => setAnswer((a) => ({ ...a, marketing: e.target.checked }))} />
                  <span><b>Send me Transmissions by SMS.</b><small>Drop alerts and event invitations. No more than one a week outside drop days.</small></span>
                </label>
                <button type="button" className="cs-confirm" onClick={confirm} disabled={!answer.consent}>Confirm</button>
                <p className="cs-tell">Or simply tell your cashier, and they will record it for you.</p>
              </>
            )}
            {privacyText && <p className="cs-privacy">{privacyText}</p>}
          </div>
          </FitToScreen>
        </main>
      )}

      {view.view === 'card' && view.card && (
        <main className="welcome cs-welcome">
          <TagBackground quiet />
          <FitToScreen watch={view.card.memberNo}>
            <WelcomeCard card={view.card} />
          </FitToScreen>
        </main>
      )}

      {view.view === 'bill' && <BillView bill={view} />}

      {view.view === 'paid' && (
        <main className="cs-paid">
          <img className="cs-logo" src="/brand/bgd-logo-dark.png" alt="Branded Gallery Dept." />
          <div className="cs-paid-body">
            <p className="eyebrow">Thank you{view.firstName ? `, ${view.firstName}` : ''}</p>
            {view.change > 0 ? (
              <><p className="cs-paid-label">Your change</p><p className="cs-paid-big">{rs(view.change)}</p></>
            ) : (
              <><p className="cs-paid-label">Paid</p><p className="cs-paid-big">{rs(view.total)}</p></>
            )}
            {view.firstName && (
              <p className="cs-paid-points">
                {view.pointsEarned > 0 ? <>You earned <b>{pts(view.pointsEarned)} points</b>. </> : null}
                Your balance is <b>{pts(view.balance)} points</b>.
              </p>
            )}
          </div>
          <p className="cs-paid-sign">Worth the drive.</p>
        </main>
      )}

      {setupNote && view.view === 'idle' && (
        <p className="cs-setup">Customer screen is set up. It shows each bill from the Point of sale and rests on Launch Arc in between.</p>
      )}
      {mode === 'manual' && !fullscreen && (
        <p className="cs-setup">Press Enter for full screen. To move this window: Windows + Shift + Left or Right arrow.</p>
      )}
    </div>
  );
}
