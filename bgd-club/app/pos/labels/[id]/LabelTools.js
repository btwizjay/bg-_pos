'use client';

import { useRouter } from 'next/navigation';

// Which labels to print: every variant or one, one per unit (in stock, or received on a GRN) or a set number
// of each, and a barcode or a QR code.
export default function LabelTools({ base, variants = [], each, only, kind, count, perUnitLabel = 'One per unit in stock' }) {
  const router = useRouter();
  const go = (patch) => {
    const u = new URLSearchParams();
    const next = { each, v: only, kind, ...patch };
    if (next.each) u.set('each', String(next.each));
    if (next.v) u.set('v', String(next.v));
    if (next.kind === 'qr') u.set('kind', 'qr');
    router.replace(`${base}${u.size ? `?${u}` : ''}`);
  };
  return (
    <div className="tk-tools label-tools">
      {variants.length > 1 && (
        <select value={only || ''} onChange={(e) => go({ v: e.target.value ? Number(e.target.value) : null })} aria-label="Variant">
          <option value="">Every variant</option>
          {variants.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}
        </select>
      )}
      <select value={each || ''} onChange={(e) => go({ each: e.target.value ? Number(e.target.value) : null })} aria-label="How many">
        <option value="">{perUnitLabel}</option>
        {[1, 2, 3, 5, 10, 20].map((n) => <option key={n} value={n}>{n} of each</option>)}
      </select>
      <select value={kind} onChange={(e) => go({ kind: e.target.value })} aria-label="Code">
        <option value="bar">Barcode</option>
        <option value="qr">QR code</option>
      </select>
      <button type="button" onClick={() => window.print()}>Print {count} {count === 1 ? 'label' : 'labels'}</button>
      <button type="button" onClick={() => window.close()}>Close</button>
    </div>
  );
}
