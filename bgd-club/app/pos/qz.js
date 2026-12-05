'use client';

import { tillQzSign } from './actions';

// The cash drawer without paper: QZ Tray, a small program on the till computer, passes the drawer signal
// (ESC p) straight to the Zonerich receipt printer. Without QZ Tray running, callers fall back to printing a
// short strip, which opens the drawer through the printer's driver.
//
// ESC p 0 25 250 and ESC p 1 25 250: a 50 ms pulse on drawer pin 2 and on pin 5, so either kind of drawer
// cable opens. Sent as hex so no byte is changed on the way.
const KICK_HEX = '1B700019FA1B700119FA';

let qzLib = null;
let printerName = null;
let state = 'idle'; // 'idle' | 'connecting' | 'ready' | 'off'
let connecting = null;

async function load() {
  if (qzLib) return qzLib;
  const mod = await import('qz-tray');
  qzLib = mod.default || mod;
  qzLib.security.setCertificatePromise((resolve, reject) => {
    fetch('/qz/digital-certificate.txt', { cache: 'no-store' }).then((r) => (r.ok ? r.text().then(resolve) : reject(new Error('No certificate'))), reject);
  });
  qzLib.security.setSignatureAlgorithm('SHA512');
  qzLib.security.setSignaturePromise((toSign) => (resolve, reject) => {
    tillQzSign(toSign).then((sig) => (sig ? resolve(sig) : reject(new Error('Not signed'))), reject);
  });
  return qzLib;
}

// Connects to QZ Tray once and finds the receipt printer. Resolves to true when the drawer can be opened.
export function connectQz() {
  if (state === 'ready') return Promise.resolve(true);
  if (connecting) return connecting;
  state = 'connecting';
  connecting = (async () => {
    try {
      const qz = await load();
      if (!qz.websocket.isActive()) await qz.websocket.connect({ retries: 1, delay: 1 });
      const all = await qz.printers.find();
      const list = Array.isArray(all) ? all : [all];
      printerName = list.find((n) => /zonerich|ab-?88/i.test(n)) || (await qz.printers.getDefault());
      state = printerName ? 'ready' : 'off';
    } catch {
      state = 'off';
    }
    connecting = null;
    return state === 'ready';
  })();
  return connecting;
}

export const qzState = () => state;
export const qzPrinter = () => printerName;

// Sends the drawer signal. Resolves to true if it went to the printer.
export async function kickDrawer() {
  if (!(await connectQz())) return false;
  try {
    await qzLib.print(qzLib.configs.create(printerName), [{ type: 'raw', format: 'command', flavor: 'hex', data: KICK_HEX }]);
    return true;
  } catch {
    state = 'off';
    return false;
  }
}

// ---------- Zebra price stickers ----------
let zebraName = null;

// Finds the Zebra label printer through QZ Tray. Resolves to its name, or null.
export async function findZebra() {
  if (zebraName) return zebraName;
  try {
    const qz = await load();
    if (!qz.websocket.isActive()) await qz.websocket.connect({ retries: 1, delay: 1 });
    const all = await qz.printers.find();
    const list = Array.isArray(all) ? all : [all];
    zebraName = list.find((n) => /zebra|zdesigner|zd ?888|\bzd\d{3}/i.test(n)) || null;
  } catch {
    zebraName = null;
  }
  return zebraName;
}

// Sends ZPL straight to the Zebra. Resolves to { ok } or { error }.
export async function printZpl(zpl) {
  const name = await findZebra();
  if (!name) return { error: 'QZ Tray could not find the Zebra. Check the QZ icon by the clock and that the Zebra is on and plugged in.' };
  try {
    await qzLib.print(qzLib.configs.create(name), [{ type: 'raw', format: 'command', flavor: 'plain', data: zpl }]);
    return { ok: true, printer: name };
  } catch (e) {
    return { error: `The Zebra did not take the job: ${e?.message || e}` };
  }
}
