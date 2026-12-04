'use client';

import { useEffect, useRef, useState } from 'react';

// The cashier's windows and the customer screen (/display) talk over a BroadcastChannel. It works between
// windows of the same browser on the same computer, instantly and without the server.
//
// Cashier to screen:  { type: 'show', view: 'idle' | 'consent' | 'card', ... }  and  { type: 'cashier-ping' }
// Screen to cashier:  { type: 'hello' } when it opens,  { type: 'screen-ping' },
//                     { type: 'consent-answer', consent, marketing } when the customer confirms on a touch screen.
export const DISPLAY_CHANNEL = 'bgd-customer-display';
export const PING_MS = 3000;

function open() {
  return typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(DISPLAY_CHANNEL);
}

// For cashier pages: keeps the customer screen showing `view` while mounted, answers a screen that has just
// opened, and reports whether a customer screen is connected. `onMessage` receives the screen's messages.
export function useCustomerScreen(view, onMessage) {
  const [connected, setConnected] = useState(false);
  const channel = useRef(null);
  const latest = useRef(view);
  const handler = useRef(onMessage);
  latest.current = view;
  handler.current = onMessage;

  useEffect(() => {
    const ch = open();
    if (!ch) return undefined;
    channel.current = ch;
    let lastSeen = 0;
    ch.onmessage = (e) => {
      const msg = e.data || {};
      if (msg.type === 'hello' || msg.type === 'screen-ping') {
        lastSeen = Date.now();
        setConnected(true);
      }
      if (msg.type === 'hello') ch.postMessage({ type: 'show', ...latest.current });
      handler.current?.(msg);
    };
    const timer = setInterval(() => {
      ch.postMessage({ type: 'cashier-ping' });
      setConnected(Date.now() - lastSeen < PING_MS * 2.5);
    }, PING_MS);
    ch.postMessage({ type: 'show', ...latest.current });
    return () => {
      clearInterval(timer);
      ch.close();
      channel.current = null;
    };
  }, []);

  // Send the view again whenever it changes.
  const key = JSON.stringify(view);
  useEffect(() => {
    channel.current?.postMessage({ type: 'show', ...latest.current });
  }, [key]);

  return connected;
}

// ---------- Opening the customer screen automatically ----------
// SmartPOS uses the customer-facing monitor for bill totals, so our window only appears there during
// registration: it opens at step 3 and closes itself after the member card. Setting it up once on the POS
// remembers that this computer has a customer screen, and gets Edge's permission to place windows on it.
const FLAG = 'bgd-customer-screen';
const WINDOW_NAME = 'bgd-customer-screen';
let popup = null;

export function customerScreenEnabled() {
  try { return localStorage.getItem(FLAG) === 'on'; } catch { return false; }
}

// Turn off: close the customer screen now so SmartPOS has the display for a bill. It stays set up, and
// comes back with Turn on, or by itself at step 3 of the next registration. The message reaches the window
// even when this page did not open it (after a reload, or from another console page).
export function turnOffCustomerScreen() {
  if (popup && !popup.closed) popup.close();
  if (typeof BroadcastChannel === 'undefined') return;
  const ch = new BroadcastChannel(DISPLAY_CHANNEL);
  ch.postMessage({ type: 'close' });
  ch.close();
}

// For pages that only need to know whether the customer screen is up (the console sidebar). It listens and
// never sends a view or a cashier ping, so it cannot change what the customer screen shows.
export function useScreenPresence() {
  const [connected, setConnected] = useState(false);
  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return undefined;
    const ch = new BroadcastChannel(DISPLAY_CHANNEL);
    let lastSeen = 0;
    ch.onmessage = (e) => {
      const t = e.data?.type;
      if (t === 'hello' || t === 'screen-ping') { lastSeen = Date.now(); setConnected(true); }
      if (t === 'screen-closed') { lastSeen = 0; setConnected(false); }
    };
    const timer = setInterval(() => setConnected(Date.now() - lastSeen < PING_MS * 2.5), 1000);
    return () => { clearInterval(timer); ch.close(); };
  }, []);
  return connected;
}

// Window features that cover the other display, when Edge allows us to know about it (Window Management).
async function otherScreenBounds() {
  if (typeof window.getScreenDetails !== 'function') return '';
  try {
    const details = await window.getScreenDetails();
    const other = details.screens.find((s) => s !== details.currentScreen && !s.isPrimary)
      || details.screens.find((s) => s !== details.currentScreen);
    if (!other) return '';
    return `,left=${other.left},top=${other.top},width=${other.width},height=${other.height}`;
  } catch {
    return '';
  }
}

// Opens (or brings forward) the customer screen. Must be called from a click or key press.
// Returns false if the browser blocked the window.
export async function openCustomerScreen({ setup = false } = {}) {
  if (popup && !popup.closed) { popup.focus(); return true; }
  const bounds = await otherScreenBounds();
  popup = window.open(setup ? '/display?setup=1' : '/display', WINDOW_NAME, `popup${bounds || ',width=1024,height=640'}`);
  return Boolean(popup);
}

// The one-time setup on the POS: remember the customer screen and open a short test on it.
export async function setUpCustomerScreen() {
  try { localStorage.setItem(FLAG, 'on'); } catch { /* still opens the test */ }
  return openCustomerScreen({ setup: true });
}
