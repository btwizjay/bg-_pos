'use client';

import { useEffect, useState } from 'react';
import { customerScreenEnabled, openCustomerScreen, setUpCustomerScreen, turnOffCustomerScreen, useScreenPresence } from './displayChannel';

// The customer screen switch. When no transaction is going on, the customer display rests on Launch Arc, and the
// Point of sale shows each bill on it. Turn off hands the display to another program; Turn on brings it back.
// Shown in the registration sidebar, under the member card and in the console sidebar.
export default function CustomerScreenControls({ variant = 'side' }) {
  const on = useScreenPresence();
  const [enabled, setEnabled] = useState(false);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { setEnabled(customerScreenEnabled()); }, []);

  async function setUp() {
    const opened = await setUpCustomerScreen();
    setEnabled(true);
    setNote(opened ? '' : 'Edge blocked the window. Allow pop-ups for this site, then try again.');
  }

  async function turnOn() {
    setBusy(true);
    const opened = await openCustomerScreen();
    setNote(opened ? '' : 'Edge blocked the window. Allow pop-ups for this site, then try again.');
    setTimeout(() => setBusy(false), 1500);
  }

  function turnOff() {
    setBusy(true);
    turnOffCustomerScreen();
    setTimeout(() => setBusy(false), 1500);
  }

  // Not set up, and no screen open by hand either: offer the setup.
  if (!enabled && !on) {
    return (
      <div className={`scr-ctl scr-${variant}`}>
        <button type="button" onClick={setUp}>Set up customer screen</button>
        {note && <small>{note}</small>}
      </div>
    );
  }
  return (
    <div className={`scr-ctl scr-${variant}`}>
      <p className={on ? 'on' : ''}><i /> {on ? 'Customer screen on' : 'Customer screen off'}</p>
      {on
        ? <button type="button" onClick={turnOff} disabled={busy}>Turn off</button>
        : <button type="button" onClick={turnOn} disabled={busy}>Turn on</button>}
      {note && <small>{note}</small>}
    </div>
  );
}
