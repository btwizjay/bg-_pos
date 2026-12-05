'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { stickersZpl } from '@/lib/zpl';
import { printZpl, chooseZebra } from '../../qz';

const NUDGE_KEY = 'bgd-zebra-nudge';
const DEFAULT_NUDGE = { x: 0, y: 0, gap: 3 };

// Which labels to print and on what: every variant or one, one per unit (in stock, or received on a GRN) or a
// set number of each, the Zebra stickers or the receipt printer. For the Zebra, the print can be nudged a
// little if it lands off the stickers; the nudge is kept on this computer.
export default function LabelTools({ base, variants = [], each, only, layout, count, labels = [], perUnitLabel = 'One per unit in stock', brands = null, brand = '' }) {
  const router = useRouter();
  const [nudge, setNudge] = useState(DEFAULT_NUDGE);
  const [showNudge, setShowNudge] = useState(false);
  const [zebra, setZebra] = useState({ busy: false, msg: '', bad: false, printers: [] });

  useEffect(() => {
    try { setNudge({ ...DEFAULT_NUDGE, ...JSON.parse(localStorage.getItem(NUDGE_KEY) || '{}') }); } catch { /* keep the default */ }
  }, []);
  useEffect(() => {
    const r = document.documentElement.style;
    r.setProperty('--zx', `${nudge.x}mm`);
    r.setProperty('--zy', `${nudge.y}mm`);
    r.setProperty('--zgap', `${nudge.gap}mm`);
  }, [nudge]);
  const setN = (k, v) => {
    const next = { ...nudge, [k]: Math.round(Math.min(Math.max(v, k === 'gap' ? 0 : -5), 5) * 10) / 10 };
    setNudge(next);
    try { localStorage.setItem(NUDGE_KEY, JSON.stringify(next)); } catch { /* fine */ }
  };

  const go = (patch) => {
    const [path, kept] = base.split('?');
    const u = new URLSearchParams(kept || '');
    const next = { each, v: only, layout, ...patch };
    if (next.each) u.set('each', String(next.each));
    if (next.v) u.set('v', String(next.v));
    if (next.layout && next.layout !== 'zebra') u.set('layout', next.layout);
    if ('brand' in patch) { if (patch.brand) u.set('brand', patch.brand); else u.delete('brand'); }
    router.replace(`${path}${u.size ? `?${u}` : ''}`);
  };
  const isZebra = layout === 'zebra';
  // Straight to the Zebra through QZ Tray: no print window, no paper size to choose.
  async function sendToZebra() {
    if (!labels.length || zebra.busy) return;
    if (labels.length > 200 && !window.confirm(`Print ${labels.length} stickers on the Zebra?`)) return;
    setZebra({ busy: true, msg: 'Sending to the Zebra…', bad: false, printers: [] });
    const r = await printZpl(stickersZpl(labels, nudge));
    setZebra(r.ok
      ? { busy: false, msg: `Sent ${labels.length} ${labels.length === 1 ? 'sticker' : 'stickers'} to ${r.printer}.`, bad: false, printers: [] }
      : { busy: false, msg: r.error, bad: true, printers: r.printers || [] });
  }
  return (
    <div className="tk-tools label-tools">
      {brands && (
        <select value={brand} onChange={(e) => go({ brand: e.target.value })} aria-label="Brand">
          <option value="">All brands</option>
          {brands.map((b) => <option key={b.brand} value={b.brand}>{b.brand} ({b.pieces})</option>)}
        </select>
      )}
      {variants.length > 1 && (
        <select value={only || ''} onChange={(e) => go({ v: e.target.value ? Number(e.target.value) : null })} aria-label="Variant">
          <option value="">Every variant</option>
          {variants.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}
        </select>
      )}
      <select value={each || ''} onChange={(e) => go({ each: e.target.value ? Number(e.target.value) : null })} aria-label="How many">
        <option value="">{perUnitLabel}</option>
        {[1, 2, 3, 4, 6, 10, 20].map((n) => <option key={n} value={n}>{n} of each</option>)}
      </select>
      <select value={layout} onChange={(e) => go({ layout: e.target.value })} aria-label="Printer">
        <option value="zebra">Zebra stickers, 38 × 23 mm, two across</option>
        <option value="receipt">Receipt printer, barcode</option>
        <option value="receipt-qr">Receipt printer, QR code</option>
      </select>
      {isZebra && <button type="button" onClick={() => setShowNudge((v) => !v)}>Adjust position</button>}
      {isZebra && <button type="button" className="label-zebra-btn" onClick={sendToZebra} disabled={zebra.busy || !count}>Print {count} on Zebra</button>}
      <button type="button" onClick={() => window.print()}>{isZebra ? 'Print with print window' : `Print ${count} ${count === 1 ? 'label' : 'labels'}`}</button>
      <button type="button" onClick={() => window.close()}>Close</button>
      {zebra.msg && <p className={`label-hint${zebra.bad ? ' bad' : ''}`} role="status">{zebra.msg}</p>}
      {zebra.printers.length > 0 && (
        <div className="label-nudge">
          <span>Printers on this computer:</span>
          {zebra.printers.map((n) => (
            <button key={n} type="button" onClick={() => { chooseZebra(n); setZebra({ busy: false, msg: `${n} chosen. Press Print on Zebra again.`, bad: false, printers: [] }); }}>{n}</button>
          ))}
        </div>
      )}
      {isZebra && <p className="label-hint"><b>Print on Zebra</b> sends the stickers straight to the Zebra (needs QZ Tray on this computer; works from any window). <b>Print with print window</b> is the old way: only from normal Edge, choosing the Zebra, paper 77.5 × 26 mm, margins None, scale 100.</p>}
      {isZebra && showNudge && (
        <div className="label-nudge">
          <span>Move the print if it lands off the stickers (kept on this computer):</span>
          <label>Right <input type="number" step="0.5" value={nudge.x} onChange={(e) => setN('x', Number(e.target.value))} /> mm</label>
          <label>Down <input type="number" step="0.5" value={nudge.y} onChange={(e) => setN('y', Number(e.target.value))} /> mm</label>
          <label>Gap between stickers <input type="number" step="0.5" value={nudge.gap} onChange={(e) => setN('gap', Number(e.target.value))} /> mm</label>
          <button type="button" onClick={() => { setNudge(DEFAULT_NUDGE); try { localStorage.removeItem(NUDGE_KEY); } catch { /* fine */ } }}>Reset</button>
        </div>
      )}
    </div>
  );
}
