'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { intakeAction } from '../actions';

const SIZE_SETS = [['S', 'M', 'L', 'XL', 'XXL'], ['28', '30', '32', '34', '36', '38'], ['2Y', '4Y', '6Y', '8Y', '10Y'], ['Free size']];
const COLOURS = ['Black', 'White', 'Navy', 'Blue', 'Grey', 'Beige', 'Red', 'Green', 'Pink', 'Brown'];
const rs = (n) => `Rs ${Number(n || 0).toLocaleString('en-LK')}`;

// A photo from the camera or gallery, shrunk to at most 640 px so it stays small (stored with the style).
async function shrink(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const scale = Math.min(1, 640 / Math.max(img.width, img.height));
    const c = document.createElement('canvas');
    c.width = Math.round(img.width * scale);
    c.height = Math.round(img.height * scale);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.72);
  } finally {
    URL.revokeObjectURL(url);
  }
}

function Chips({ items, onRemove }) {
  return (
    <div className="ub-chips">
      {items.map((x) => <span key={x} className="ub-chip">{x}<button type="button" onClick={() => onRemove(x)} aria-label={`Remove ${x}`}>×</button></span>)}
    </div>
  );
}

export default function IntakeForm({ categories, styles, initialStyle, existing, presetSizes, presetColours, altCode }) {
  const router = useRouter();
  const [mode, setMode] = useState(initialStyle ? 'existing' : 'new');
  const [styleId, setStyleId] = useState(initialStyle ? String(initialStyle) : '');
  const [style, setStyle] = useState({ name: '', categoryId: '', floor: '', price: '', cost: '' });
  const [photo, setPhoto] = useState(null);
  const [sizes, setSizes] = useState(() => [...new Set([...existing.map((e) => e.size).filter(Boolean), ...presetSizes])]);
  const [colours, setColours] = useState(() => [...new Set([...existing.map((e) => e.colour).filter(Boolean), ...presetColours])]);
  const [sizeIn, setSizeIn] = useState('');
  const [colourIn, setColourIn] = useState('');
  const [qty, setQty] = useState({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [done, setDone] = useState(null);

  useEffect(() => { if (mode === 'existing' && styleId && String(styleId) !== String(initialStyle || '')) router.push(`/admin/unbranded/intake?style=${styleId}${altCode ? `&alt=${encodeURIComponent(altCode)}` : ''}`); }, [styleId]); // eslint-disable-line react-hooks/exhaustive-deps

  const have = useMemo(() => Object.fromEntries(existing.map((e) => [`${(e.size || '').toLowerCase()}|${(e.colour || '').toLowerCase()}`, e.stock])), [existing]);
  const rows = colours.length ? colours : [''];
  const cols = sizes.length ? sizes : [''];
  const key = (s, c) => `${s.toLowerCase()}|${c.toLowerCase()}`;
  const total = Object.values(qty).reduce((a, n) => a + (Number(n) || 0), 0);
  const add = (list, set, v) => { const t = v.trim(); if (t && !list.some((x) => x.toLowerCase() === t.toLowerCase())) set([...list, t].slice(0, 20)); };

  async function save() {
    setBusy(true);
    setErr('');
    const cells = [];
    for (const c of rows) for (const s of cols) { const n = Number(qty[key(s, c)]) || 0; if (n > 0) cells.push({ size: s, colour: c, qty: n }); }
    const payload = { cells, altCode };
    if (mode === 'existing') payload.productId = Number(styleId);
    else payload.style = { ...style, photo };
    const r = await intakeAction(payload).catch(() => ({ error: 'The console could not be reached. Try again.' }));
    setBusy(false);
    if (r.error) { setErr(r.error); return; }
    setDone(r);
  }

  if (done) {
    return (
      <div className="card ub-done" role="status">
        <h2 style={{ marginTop: 0 }}>Saved: {done.name}</h2>
        <p>{done.units} pieces in {done.lines.length} {done.lines.length === 1 ? 'size/colour' : 'sizes/colours'}{done.created ? `, ${done.created} new` : ''}. {done.labels} labels are waiting to print.</p>
        <table className="t"><thead><tr><th>Size</th><th>Colour</th><th>SKU</th><th>Barcode</th><th className="right">Added</th><th className="right">In stock</th></tr></thead>
          <tbody>{done.lines.map((l) => <tr key={l.variantId}><td>{l.size || '—'}</td><td>{l.colour || '—'}</td><td className="num">{l.sku}</td><td className="num">{l.barcode}</td><td className="right num">{l.qty}</td><td className="right num">{l.stock}</td></tr>)}</tbody>
        </table>
        <div className="actions" style={{ marginTop: 14 }}>
          <Link className="btn" href="/pos/labels/queue" target="_blank">Print labels</Link>
          <Link className="btn ghost" href={`/admin/products/${done.productId}`}>Open the style</Link>
          <a className="btn ghost" href="/admin/unbranded/intake">Next intake</a>
        </div>
      </div>
    );
  }

  return (
    <div className="ub-intake">
      {altCode && <p className="product-note" role="note"><b>Old sticker</b> {altCode} will be linked to the size and colour you enter (enter one only), so it scans from now on.</p>}

      <section className="card form">
        <h2 style={{ margin: 0 }}>1. Style</h2>
        <div className="ub-mode">
          <label className="check"><input type="radio" checked={mode === 'existing'} onChange={() => setMode('existing')} /> An existing style</label>
          <label className="check"><input type="radio" checked={mode === 'new'} onChange={() => { setMode('new'); setStyleId(''); }} /> A new style</label>
        </div>
        {mode === 'existing' ? (
          <div className="field"><label htmlFor="style">Style</label>
            <select id="style" value={styleId} onChange={(e) => setStyleId(e.target.value)}>
              <option value="">Choose…</option>
              {styles.map((s) => <option key={s.id} value={s.id}>{s.label} · {rs(s.price)}</option>)}
            </select>
          </div>
        ) : (
          <>
            <div className="form cols">
              <div className="field"><label htmlFor="name">Style name</label><input id="name" value={style.name} onChange={(e) => setStyle({ ...style, name: e.target.value })} placeholder="Linen shirt, short sleeve" maxLength={120} /></div>
              <div className="field"><label htmlFor="cat">Category</label>
                <select id="cat" value={style.categoryId} onChange={(e) => setStyle({ ...style, categoryId: e.target.value })}>
                  <option value="">Choose…</option>
                  {categories.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.code})</option>)}
                </select>
              </div>
            </div>
            <div className="form cols">
              <div className="field"><label htmlFor="price">Selling price (Rs)</label><input id="price" inputMode="numeric" value={style.price} onChange={(e) => setStyle({ ...style, price: e.target.value })} placeholder="2,990" /></div>
              <div className="field"><label htmlFor="cost">Cost (Rs, optional)</label><input id="cost" inputMode="numeric" value={style.cost} onChange={(e) => setStyle({ ...style, cost: e.target.value })} /></div>
              <div className="field"><label>Floor</label>
                <div className="ub-mode">
                  <label className="check"><input type="radio" name="floor" checked={style.floor === 'LADIES'} onChange={() => setStyle({ ...style, floor: 'LADIES' })} /> Ladies</label>
                  <label className="check"><input type="radio" name="floor" checked={style.floor === 'MENS'} onChange={() => setStyle({ ...style, floor: 'MENS' })} /> Men&rsquo;s</label>
                </div>
              </div>
            </div>
            <div className="field"><label htmlFor="photo">Photo (optional)</label>
              <input id="photo" type="file" accept="image/*" capture="environment" onChange={async (e) => { const f = e.target.files?.[0]; if (f) setPhoto(await shrink(f)); }} />
              {photo && <img src={photo} alt="Style" className="ub-photo" />}
            </div>
          </>
        )}
      </section>

      <section className="card form">
        <h2 style={{ margin: 0 }}>2. Sizes and colours</h2>
        <div className="ub-pick">
          <div>
            <p className="pos-results-head">Sizes</p>
            <Chips items={sizes} onRemove={(x) => setSizes(sizes.filter((y) => y !== x))} />
            <div className="actions">
              <input value={sizeIn} onChange={(e) => setSizeIn(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(sizes, setSizes, sizeIn); setSizeIn(''); } }} placeholder="Add a size" style={{ width: 120 }} />
              {SIZE_SETS.map((set) => <button key={set.join()} type="button" className="btn ghost small" onClick={() => setSizes([...new Set([...sizes, ...set])])}>{set.length > 1 ? `${set[0]}–${set[set.length - 1]}` : set[0]}</button>)}
            </div>
          </div>
          <div>
            <p className="pos-results-head">Colours</p>
            <Chips items={colours} onRemove={(x) => setColours(colours.filter((y) => y !== x))} />
            <div className="actions">
              <input value={colourIn} onChange={(e) => setColourIn(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(colours, setColours, colourIn); setColourIn(''); } }} placeholder="Add a colour" style={{ width: 130 }} />
              {COLOURS.filter((c) => !colours.includes(c)).slice(0, 6).map((c) => <button key={c} type="button" className="btn ghost small" onClick={() => add(colours, setColours, c)}>{c}</button>)}
            </div>
          </div>
        </div>
      </section>

      <section className="card form">
        <h2 style={{ margin: 0 }}>3. How many are here</h2>
        <div className="table-scroll">
          <table className="t ub-grid">
            <thead><tr><th>Colour \ Size</th>{cols.map((s) => <th key={s} className="right">{s || 'One size'}</th>)}</tr></thead>
            <tbody>
              {rows.map((c) => (
                <tr key={c}>
                  <th>{c || 'One colour'}</th>
                  {cols.map((s) => {
                    const k = key(s, c);
                    return (
                      <td key={k} className="right">
                        <input inputMode="numeric" value={qty[k] || ''} onChange={(e) => setQty({ ...qty, [k]: e.target.value.replace(/\D/g, '').slice(0, 5) })} placeholder="0" aria-label={`${c || 'One colour'} ${s || 'one size'}`} />
                        {have[k] !== undefined && <small className="muted">has {have[k]}</small>}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {err && <p className="reg-error" role="alert">{err}</p>}
        <div className="actions">
          <button type="button" className="btn" onClick={save} disabled={busy || total === 0 || (mode === 'existing' && !styleId)}>{busy ? 'Saving' : `Save ${total} ${total === 1 ? 'piece' : 'pieces'}`}</button>
          <span className="small muted">Each piece gets a label in Labels to print.</span>
        </div>
      </section>
    </div>
  );
}
