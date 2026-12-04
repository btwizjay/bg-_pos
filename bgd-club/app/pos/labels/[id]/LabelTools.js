'use client';

import { useRouter } from 'next/navigation';

// Which labels to print: every variant or one, and one per unit in stock or a set number of each.
export default function LabelTools({ productId, variants, each, only, count }) {
  const router = useRouter();
  const go = (patch) => {
    const u = new URLSearchParams();
    const next = { each, v: only, ...patch };
    if (next.each) u.set('each', String(next.each));
    if (next.v) u.set('v', String(next.v));
    router.replace(`/pos/labels/${productId}${u.size ? `?${u}` : ''}`);
  };
  return (
    <div className="tk-tools label-tools">
      <select value={only || ''} onChange={(e) => go({ v: e.target.value ? Number(e.target.value) : null })} aria-label="Variant">
        <option value="">Every variant</option>
        {variants.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}
      </select>
      <select value={each || ''} onChange={(e) => go({ each: e.target.value ? Number(e.target.value) : null })} aria-label="How many">
        <option value="">One per unit in stock</option>
        {[1, 2, 3, 5, 10, 20].map((n) => <option key={n} value={n}>{n} of each</option>)}
      </select>
      <button type="button" onClick={() => window.print()}>Print {count} {count === 1 ? 'label' : 'labels'}</button>
      <button type="button" onClick={() => window.close()}>Close</button>
    </div>
  );
}
