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
const ZEBRA_KEY = 'bgd-zebra-printer';

// Every printer Windows has, through QZ Tray. Resolves to { printers } or { error } when QZ Tray can't be reached.
export async function listPrinters() {
  try {
    const qz = await load();
    if (!qz.websocket.isActive()) await qz.websocket.connect({ retries: 1, delay: 1 });
    const all = await qz.printers.find();
    return { printers: (Array.isArray(all) ? all : [all]).filter(Boolean) };
  } catch (e) {
    return { error: `This window could not reach QZ Tray (${e?.message || e}). Check the QZ icon by the clock; if Edge asks to allow access to devices on the local network, choose Allow.` };
  }
}

// The Zebra: the one chosen on this computer before, else one whose name looks like a Zebra.
// Resolves to { name } or { error, printers } (the list to choose from).
export async function findZebra() {
  const r = await listPrinters();
  if (r.error) return { error: r.error, printers: [] };
  let saved = null;
  try { saved = localStorage.getItem(ZEBRA_KEY); } catch { /* none */ }
  if (saved && r.printers.includes(saved)) return { name: saved };
  const guess = r.printers.find((n) => /zebra|zdesigner|zd ?888|\bzd\d{3}|label/i.test(n));
  if (guess) return { name: guess };
  return { error: 'Choose the Zebra from the list below; this computer will remember it.', printers: r.printers };
}

export function chooseZebra(name) {
  try { localStorage.setItem(ZEBRA_KEY, name); } catch { /* fine */ }
}

// Sends ZPL straight to the Zebra. Resolves to { ok, printer } or { error, printers }.
export async function printZpl(zpl) {
  const z = await findZebra();
  if (!z.name) return z;
  try {
    await qzLib.print(qzLib.configs.create(z.name), [{ type: 'raw', format: 'command', flavor: 'plain', data: zpl }]);
    return { ok: true, printer: z.name };
  } catch (e) {
    return { error: `${z.name} did not take the job: ${e?.message || e}`, printers: [] };
  }
}
