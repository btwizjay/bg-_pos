'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { priceBill, settle, CARD_TYPES } from '@/lib/pos-calc';
import { rs, pts } from '@/lib/format';
import { useCustomerScreen, customerScreenEnabled, openCustomerScreen } from '../register/displayChannel';
import CustomerScreenControls from '../register/CustomerScreenControls';
import { connectQz, kickDrawer } from './qz';
import { tillSearch, tillPickMember, tillSendCode, tillVerifyCode, tillComplete, tillOpenDrawer, tillLinkBarcode, tillSuggest, tillApprove, tillLinkUnbranded } from './actions';

// The till. One box takes everything the cashier scans or types: an item's barcode or SKU adds it, a member
// ticket or mobile number puts the member on the bill. "3*" before a code adds three. The bill is kept in this
// browser, so a reload never loses it, and bills can be put on hold while a customer tries something on.
// The customer screen follows the bill line by line, then shows the change and the points earned.
//
// Keys: F2 the scan box, F4 bill discount, F8 pay, Esc back, Enter on "Paid" starts the next bill.

const EMPTY = { lines: [], member: null, billDiscount: null, points: null, note: '' };
const EMPTY_PAY = { cards: [], bank: '', bankRef: '', cash: '' };
// The drawer opens through the receipt printer: printing this little page makes the printer kick it open.
const openDrawerWindow = () => window.open('/pos/drawer', 'bgd-drawer', 'popup,width=320,height=240');
const num = (v) => Math.round(Number(String(v ?? '').replace(/[^\d.]/g, '')) || 0);
const newKey = () => Math.random().toString(36).slice(2, 10);

function load(key, fallback) {
  try { const v = JSON.parse(localStorage.getItem(key) || 'null'); return v ?? fallback; } catch { return fallback; }
}
function save(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* private mode: the bill still works */ }
}

// A discount as typed, for display: "10%" or "Rs 500".
const discountText = (d) => (d && Number(d.value) > 0 ? (d.type === 'pct' ? `${d.value}%` : rs(d.value)) : '');

function DiscountEditor({ value, onSave, onCancel, title }) {
  const [type, setType] = useState(value?.type || 'pct');
  const [amount, setAmount] = useState(value?.value ? String(value.value) : '');
  const input = useRef(null);
  useEffect(() => { input.current?.focus(); }, []);
  return (
    <form className="pos-disc" onSubmit={(e) => { e.preventDefault(); onSave(num(amount) > 0 ? { type, value: Math.min(num(amount), type === 'pct' ? 100 : 100000000) } : null); }}>
      <b>{title}</b>
      <div className="segmented">
        <label><input type="radio" checked={type === 'pct'} onChange={() => setType('pct')} /> <span>%</span></label>
        <label><input type="radio" checked={type === 'rs'} onChange={() => setType('rs')} /> <span>Rs</span></label>
      </div>
      <input ref={input} value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="numeric" placeholder={type === 'pct' ? '10' : '500'} aria-label="Discount" />
      <button type="submit" className="btn small">Apply</button>
      {value && <button type="button" className="btn ghost small" onClick={() => onSave(null)}>Remove</button>}
      <button type="button" className="btn ghost small" onClick={onCancel}>Cancel</button>
    </form>
  );
}

export default function PosTerminal({ user, shift, vatPct, staffMaxDiscountPct, stockLimits, minRedeem, floatLabel, terminals = [], quickSale = false, categories = [] }) {
  const CART_KEY = `bgd-pos-cart-${user.id}`;
  const HOLDS_KEY = `bgd-pos-holds-${user.id}`;
  const PRINT_KEY = 'bgd-pos-autoprint';

  const [cart, setCart] = useState(EMPTY);
  const [holds, setHolds] = useState([]);
  const [ready, setReady] = useState(false);
  const [stage, setStage] = useState('cart'); // 'cart' | 'pay' | 'done'
  const [pay, setPay] = useState(EMPTY_PAY);
  const [done, setDone] = useState(null);
  const [scan, setScan] = useState('');
  const [results, setResults] = useState(null);
  const [suggest, setSuggest] = useState([]); // items matching what is typed so far
  const suggestTimer = useRef(null);
  const findRef = useRef(null);
  const lastKey = useRef(0);
  const burst = useRef(false);
  const suggestId = useRef(0);
  const [message, setMessage] = useState(null); // { text, tone: 'err' | 'ok' }
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(null); // a line key, or 'bill'
  const [showHolds, setShowHolds] = useState(false);
  const [autoPrint, setAutoPrint] = useState(true);
  const [drawerAsk, setDrawerAsk] = useState(false);
  const [quickAsk, setQuickAsk] = useState(false);
  const [qzOk, setQzOk] = useState(false);
  const scanRef = useRef(null);

  // QZ Tray on this computer opens the drawer without paper; found once when the till opens.
  useEffect(() => { connectQz().then(setQzOk); }, []);

  // The bill survives a reload: it lives in this browser until it is paid or cleared.
  useEffect(() => {
    setCart({ ...EMPTY, ...load(CART_KEY, EMPTY) });
    setHolds(load(HOLDS_KEY, []));
    setAutoPrint(load(PRINT_KEY, true) !== false);
    setReady(true);
  }, [CART_KEY, HOLDS_KEY]);
  useEffect(() => { if (ready) save(CART_KEY, cart); }, [cart, ready, CART_KEY]);
  useEffect(() => { if (ready) save(HOLDS_KEY, holds); }, [holds, ready, HOLDS_KEY]);

  const bill = useMemo(() => priceBill(cart.lines.map((l) => ({ ...l, unitPrice: l.price })), cart.billDiscount, vatPct), [cart.lines, cart.billDiscount, vatPct]);
  const pointsOn = cart.points?.verified ? cart.points.points : 0;
  const cardTotal = pay.cards.reduce((a, c) => a + num(c.amount), 0);
  const st = settle(bill.total, { points: pointsOn, card: cardTotal, bank: num(pay.bank), cashTendered: num(pay.cash) });
  const overLimit = !user.owner && bill.discountPct > staffMaxDiscountPct + 1e-9;
  const pointsTooMany = pointsOn > bill.total;

  const focusScan = () => setTimeout(() => scanRef.current?.focus(), 0);
  const flash = (text, tone = 'err') => setMessage(text ? { text, tone } : null);

  // The customer screen: Launch Arc when nothing is going on, the bill while it is built, then "Thank you".
  const screenView = useMemo(() => {
    if (stage === 'done' && done) {
      return { view: 'paid', total: done.total, change: done.change, pointsUsed: done.pointsUsed, pointsEarned: done.pointsEarned, balance: done.balance, firstName: done.member?.firstName || null };
    }
    if (cart.lines.length === 0 && !cart.member) return { view: 'idle' };
    return {
      view: 'bill',
      lines: bill.lines.slice(-30).map((l) => ({ label: l.label, qty: l.qty, price: l.unitPrice, discount: l.ownDiscount, total: l.net })),
      items: bill.items,
      subtotal: bill.subtotal,
      discount: bill.discount,
      total: bill.total,
      points: pointsOn,
      due: Math.max(bill.total - pointsOn, 0),
      member: cart.member ? { firstName: cart.member.firstName, tier: cart.member.tier, points: cart.member.points } : null,
    };
  }, [stage, done, cart.lines, cart.member, bill, pointsOn]);
  const screenOn = useCustomerScreen(screenView);

  // The first scan of the day brings the customer screen up by itself, once it has been set up on this computer.
  function wakeScreen() {
    if (!screenOn && customerScreenEnabled()) openCustomerScreen();
  }

  // How many of a catalogue item are on the bill (all its lines), and how many more its stock allows.
  const onBill = (variantId, lines = cart.lines) => lines.filter((l) => l.variantId === variantId).reduce((a, l) => a + l.qty, 0);
  const roomFor = (v) => Math.max(0, Number(v.stock) - onBill(v.id));

  function addVariant(v, qty = 1, typedPrice = null) {
    // Never more on the bill than there is in stock.
    const room = roomFor(v);
    if (room <= 0) {
      flash(Number(v.stock) > 0 ? `All ${v.stock} of ${v.label} in stock are on the bill already.` : `${v.label} shows no stock. If it is in the shop, ask the owner to correct its stock.`);
      setResults(null);
      focusScan();
      return;
    }
    if (qty > room) {
      flash(`Only ${v.stock} of ${v.label} in stock, so ${room} added.`, 'warn');
      qty = room;
    } else flash(null);
    if (typedPrice !== null) {
      wakeScreen();
      setCart((c) => ({ ...c, lines: [...c.lines, { key: newKey(), variantId: v.id, label: v.label, sku: v.sku, price: typedPrice, typedPrice: true, stock: v.stock, qty, discount: null }] }));
      setResults(null);
      flash(null);
      focusScan();
      return;
    }
    wakeScreen();
    setCart((c) => {
      const last = c.lines[c.lines.length - 1];
      // Scanning the same item again counts it again on the same line.
      if (last && last.variantId === v.id && !last.discount && !last.typedPrice) {
        return { ...c, lines: c.lines.map((l) => (l.key === last.key ? { ...l, qty: Math.min(l.qty + qty, 999) } : l)) };
      }
      return { ...c, lines: [...c.lines, { key: newKey(), variantId: v.id, label: v.label, sku: v.sku, price: v.price, stock: v.stock, qty, discount: null }] };
    });
    setResults(null);
  }

  // An item sold by its SKU alone, at the price the cashier enters. Each entry is its own line, so the same SKU
  // can go on the bill as many times as it leaves the shop.
  function addOpen({ sku, price, name, qty }) {
    wakeScreen();
    const label = name ? `${name} · ${sku}` : sku;
    setCart((c) => ({ ...c, lines: [...c.lines, { key: newKey(), open: true, sku, name, label, price, qty, discount: null }] }));
    setResults(null);
    flash(null);
    focusScan();
  }

  function setMember(m) {
    wakeScreen();
    // A different member means any points code belongs to someone else.
    setCart((c) => ({ ...c, member: m, points: c.member?.id === m?.id ? c.points : null }));
    setResults(null);
    flash(m ? `${m.name} is on the bill: ${m.tier || 'member'}, ${pts(m.points)} points.` : null, 'ok');
  }

  async function onScan(e) {
    e.preventDefault();
    await runScan(scan.trim());
  }

  // Suggestions while typing: a short pause after the last key asks the console for matching items. A scanner
  // types its whole code and presses Enter within that pause, so a scan never shows the list.
  function typed(value) {
    setScan(value);
    clearTimeout(suggestTimer.current);
    // A scanner types a whole code in a few milliseconds per key: no suggestions for that, the Enter adds it.
    const now = performance.now();
    if (value.length <= 1) burst.current = false;
    else if (now - lastKey.current < 35) burst.current = true;
    lastKey.current = now;
    const text = value.trim();
    if (burst.current || text.length < 2 || /^\d+\s*[*xX]\s*$/.test(text)) { setSuggest([]); return; }
    const id = ++suggestId.current;
    suggestTimer.current = setTimeout(async () => {
      const r = await tillSuggest(text).catch(() => ({ matches: [] }));
      if (id === suggestId.current) setSuggest(r.matches || []);
    }, 250);
  }
  // Closes the suggestions and search results, back to the bill.
  function closeFind() {
    clearTimeout(suggestTimer.current);
    suggestId.current += 1;
    setSuggest([]);
    setResults(null);
    focusScan();
  }
  // A click anywhere outside the scan box and its lists closes the lists (a price being typed stays open).
  useEffect(() => {
    const onDown = (e) => {
      if (!findRef.current || findRef.current.contains(e.target)) return;
      setSuggest([]);
      setResults((r) => (r && (r.openSku || r.unpriced) ? r : null));
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, []);

  function pickSuggestion(v) {
    suggestId.current += 1;
    setSuggest([]);
    setScan('');
    addVariant(v, 1);
    focusScan();
  }

  // What was scanned or typed: an item, a member, or a search. Also used when a barcode lands in a price box.
  async function runScan(raw) {
    burst.current = false;
    clearTimeout(suggestTimer.current);
    suggestId.current += 1;
    setSuggest([]);
    if (!raw || busy) return;
    const mult = /^(\d{1,3})\s*[*xX]\s*(.+)$/.exec(raw);
    const qty = mult ? Math.max(1, Math.min(Number(mult[1]), 999)) : 1;
    const text = mult ? mult[2] : raw;
    setBusy(true);
    try {
      const r = await tillSearch(text);
      setScan('');
      // A catalogue item without a selling price yet asks for the price from the tag, like an unknown SKU.
      if (r.exact && r.exact.price === 0) setResults({ unpriced: r.exact, qty, text });
      else if (r.exact) addVariant(r.exact, qty);
      else if (r.member) setMember(r.member);
      else {
        setResults({ ...r, qty, text });
        flash(r.note || null);
      }
    } catch {
      flash('The console could not be reached. Check the connection and scan again.');
    } finally {
      setBusy(false);
      focusScan();
    }
  }

  async function pickMember(id) {
    const m = await tillPickMember(id);
    if (m) setMember(m);
    focusScan();
  }

  const updateLine = (key, patch) => setCart((c) => ({ ...c, lines: c.lines.map((l) => (l.key === key ? { ...l, ...patch } : l)) }));
  const removeLine = (key) => { setCart((c) => ({ ...c, lines: c.lines.filter((l) => l.key !== key) })); setEditing(null); focusScan(); };

  function clearBill() {
    if (cart.lines.length && !window.confirm('Clear this bill?')) return;
    setCart(EMPTY);
    setPay(EMPTY_PAY);
    setEditing(null);
    setResults(null);
    flash(null);
    focusScan();
  }

  function holdBill() {
    if (cart.lines.length === 0) return;
    const label = cart.member ? cart.member.name : `${bill.items} ${bill.items === 1 ? 'item' : 'items'}`;
    setHolds((h) => [...h, { id: newKey(), at: new Date().toISOString(), label, total: bill.total, cart: { ...cart, points: null } }].slice(-12));
    setCart(EMPTY);
    setPay(EMPTY_PAY);
    flash(`Bill on hold: ${label}, ${rs(bill.total)}. Recall it from Holds.`, 'ok');
    focusScan();
  }

  function recall(h) {
    if (cart.lines.length) {
      // Swap: the bill on screen goes on hold in its place.
      const label = cart.member ? cart.member.name : `${bill.items} ${bill.items === 1 ? 'item' : 'items'}`;
      setHolds((list) => [...list.filter((x) => x.id !== h.id), { id: newKey(), at: new Date().toISOString(), label, total: bill.total, cart: { ...cart, points: null } }]);
    } else {
      setHolds((list) => list.filter((x) => x.id !== h.id));
    }
    setCart({ ...EMPTY, ...h.cart });
    setShowHolds(false);
    focusScan();
  }

  function startPay() {
    if (cart.lines.length === 0) { flash('Scan an item first.'); return; }
    if (overLimit) { flash(`Discounts come to ${bill.discountPct.toFixed(1)}%. Staff can give up to ${staffMaxDiscountPct}%; ask the owner.`); return; }
    setEditing(null);
    setResults(null);
    setStage('pay');
  }

  async function complete() {
    if (busy) return;
    setBusy(true);
    flash(null);
    // The receipt window opens straight away, while the click still counts, and loads the receipt once it exists.
    const receipt = autoPrint ? window.open('about:blank', 'bgd-receipt', 'popup,width=420,height=760') : null;
    // Cash to put away: QZ Tray opens the drawer after the sale; without it and without a receipt, a short strip.
    const cashIn = st.cash > 0;
    const drawer = cashIn && !qzOk && !autoPrint ? openDrawerWindow() : null;
    try {
      const r = await tillComplete({
        lines: cart.lines.map((l) => (l.quick ? { quick: true, categoryId: l.categoryId, price: l.price, qty: l.qty, discount: l.discount, token: l.token, label: l.label } : l.open ? { sku: l.sku, price: l.price, name: l.name, qty: l.qty, discount: l.discount } : { variantId: l.variantId, qty: l.qty, discount: l.discount, price: l.typedPrice ? l.price : undefined })),
        billDiscount: cart.billDiscount,
        memberId: cart.member?.id || null,
        pointsCodeId: cart.points?.verified ? cart.points.codeId : null,
        pay: {
          cards: pay.cards.map((c) => ({ terminalId: c.terminalId, amount: num(c.amount), cardType: c.cardType, last4: c.last4, approval: c.approval })),
          bank: num(pay.bank), bankRef: pay.bankRef, cashTendered: num(pay.cash),
        },
        note: cart.note,
      });
      if (r.error) {
        receipt?.close();
        drawer?.close();
        flash(r.error);
        return;
      }
      if (receipt) receipt.location.href = `/pos/receipt/${r.saleId}`;
      if (cashIn && qzOk) kickDrawer();
      setDone(r);
      setStage('done');
      setCart(EMPTY);
      setPay(EMPTY_PAY);
    } catch {
      receipt?.close();
      drawer?.close();
      flash('The console could not be reached, so the sale was not saved. Check the connection and press Complete again.');
    } finally {
      setBusy(false);
    }
  }

  function nextSale() {
    setDone(null);
    setStage('cart');
    flash(null);
    focusScan();
  }

  // Keyboard shortcuts.
  const keys = useRef();
  keys.current = { stage, startPay, nextSale, setStage, editing, setEditing, results, setResults };
  useEffect(() => {
    const onKey = (e) => {
      const k = keys.current;
      if (e.key === 'F2') { e.preventDefault(); if (k.stage === 'cart') scanRef.current?.focus(); }
      if (e.key === 'F4') { e.preventDefault(); if (k.stage === 'cart') k.setEditing('bill'); }
      if (e.key === 'F8') { e.preventDefault(); if (k.stage === 'cart') k.startPay(); }
      if (e.key === 'Escape') {
        if (k.stage === 'pay') k.setStage('cart');
        else if (k.editing) k.setEditing(null);
        else if (k.results) k.setResults(null);
        setSuggest([]);
        focusScan();
      }
      if (e.key === 'Enter' && k.stage === 'done' && !(e.target instanceof HTMLButtonElement)) { e.preventDefault(); k.nextSale(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <main className="pos">
      <header className="pos-top">
        <Link href="/admin" className="pos-logo" aria-label="Back to the console"><img src="/brand/bgd-logo-dark.png" alt="Branded Gallery Dept." /></Link>
        <span className="pos-title">Point of sale</span>
        <nav className="pos-links">
          <Link href="/pos/returns">Returns</Link>
          <Link href="/pos/shift">Shift</Link>
          {user.manager && <Link href="/admin/sales/skus">SKU report</Link>}
          <Link href="/register">Register a member</Link>
          <Link href="/admin">Console</Link>
        </nav>
        {quickSale && categories.length > 0 && <button type="button" className="pos-drawer-btn" onClick={() => setQuickAsk(true)} disabled={stage !== 'cart'}>Quick sale</button>}
        <button type="button" className="pos-drawer-btn" onClick={() => setDrawerAsk(true)} disabled={stage === 'pay'} title={qzOk ? 'Opens through QZ Tray, no paper' : 'QZ Tray not found: prints a short strip'}>Open drawer<i className={`pos-qz-dot${qzOk ? ' on' : ''}`} aria-hidden="true" /></button>
        <CustomerScreenControls variant="reg" />
        <span className="pos-who">{user.name}<small>Float {floatLabel}</small></span>
      </header>

      <section className="pos-left">
        <div className="pos-find" ref={findRef}>
          <form className="pos-scan" onSubmit={onScan}>
            <input
              ref={scanRef}
              value={scan}
              onChange={(e) => typed(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Escape') closeFind(); }}
              placeholder="Scan an item or member ticket, or type a name, SKU or mobile"
              autoFocus
              autoComplete="off"
              spellCheck={false}
              disabled={stage !== 'cart'}
              aria-label="Scan or search"
            />
            <button type="submit" className="btn" disabled={busy || stage !== 'cart'}>{busy ? 'Finding' : 'Add'}</button>
          </form>

          {suggest.length > 0 && !results && stage === 'cart' && (
            <div className="pos-pop" role="listbox" aria-label="Closest items">
              <div className="pos-pop-head">
                <span className="pos-results-head">Closest items</span>
                <button type="button" className="pos-pop-x" onClick={closeFind}>✕ Close <kbd>Esc</kbd></button>
              </div>
              <ul className="pos-cards">
                {suggest.map((v) => <li key={v.id}><ItemCard v={v} onPick={() => pickSuggestion(v)} /></li>)}
              </ul>
            </div>
          )}

          {results && (
            <div className="pos-pop">
              <div className="pos-pop-head">
                <span className="pos-results-head">{results.text ? `“${results.text}”` : 'Search'}</span>
                <button type="button" className="pos-pop-x" onClick={closeFind}>✕ Close <kbd>Esc</kbd></button>
              </div>
            {results.matches?.length > 0 && (
              <>
                <p className="pos-results-head">Items{results.qty > 1 ? `, adding ${results.qty}` : ''}</p>
                <ul className="pos-cards">
                  {results.matches.map((v) => (
                    <li key={v.id}><ItemCard v={v} onPick={() => { addVariant(v, results.qty); focusScan(); }} /></li>
                  ))}
                </ul>
              </>
            )}
            {results.members?.length > 0 && (
              <>
                <p className="pos-results-head">Members</p>
                <ul>
                  {results.members.map((m) => (
                    <li key={m.id}>
                      <button type="button" onClick={() => pickMember(m.id)}>
                        <span><b>{m.name}</b><small>{m.memberNo} · {m.phone}</small></span>
                        <span>{m.tier}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            )}
            {results.unpriced && (
              <OpenSkuForm key={`u-${results.unpriced.id}`} sku={results.unpriced.sku} qty={results.qty} first onRescan={runScan}
                title={`${results.unpriced.label} has no selling price yet. Enter it from the tag`}
                onAdd={({ price }) => addVariant(results.unpriced, results.qty, price)} hideName />
            )}
            {results.openSku && (
              <OpenSkuForm key={results.openSku} sku={results.openSku} qty={results.qty} first={!results.matches?.length && !results.members?.length} onAdd={addOpen} onRescan={runScan} />
            )}
            {results.openSku && (
              <LinkBarcode
                key={`link-${results.openSku}`}
                manager={user.manager}
                code={results.text || results.openSku}
                onLinked={(v) => {
                  addVariant(v, results.qty);
                  setResults(null);
                  flash(`Barcode saved on ${v.label}. That tag scans from now on.`, 'ok');
                  focusScan();
                }}
              />
            )}
            {results.registerPhone && <p className="small"><Link href={`/register?phone=${encodeURIComponent(results.registerPhone)}`}>Register this customer</Link> (the bill stays here).</p>}
            </div>
          )}
        </div>

        {message && (
          <p className={`pos-msg ${message.tone}`} role={message.tone === 'err' ? 'alert' : 'status'}>
            {message.text}
            <button type="button" className="pos-msg-x" onClick={() => flash(null)} aria-label="Dismiss">✕</button>
          </p>
        )}

        <div className="pos-cart">
          {cart.lines.length === 0 ? (
            <div className="pos-empty">
              <p>Scan the first item.</p>
              <small>A member&rsquo;s ticket or mobile number puts them on the bill. Type 3* before a code to add three.</small>
            </div>
          ) : (
            <table className="pos-lines">
              <thead><tr><th>Item</th><th className="right">Qty</th><th className="right">Price</th><th className="right">Total</th></tr></thead>
              <tbody>
                {bill.lines.map((l) => (
                  <tr key={l.key} className={editing === l.key ? 'on' : ''}>
                    <td colSpan={editing === l.key ? 4 : 1}>
                      {editing === l.key ? (
                        <div className="pos-line-edit">
                          <b>{l.label}</b>
                          <div className="pos-qty">
                            <button type="button" onClick={() => updateLine(l.key, { qty: Math.max(1, l.qty - 1) })} aria-label="One less">−</button>
                            <input value={l.qty} onChange={(e) => updateLine(l.key, { qty: Math.max(1, Math.min(num(e.target.value) || 1, 999, l.open ? 999 : Number(l.stock) - onBill(l.variantId) + l.qty)) })} inputMode="numeric" aria-label="Quantity" />
                            <button type="button" onClick={() => updateLine(l.key, { qty: Math.min(999, l.qty + 1) })} aria-label="One more" disabled={l.quick || (!l.open && onBill(l.variantId) >= Number(l.stock))}>+</button>
                          </div>
                          <DiscountEditor key={`d-${l.key}`} title="Line discount" value={l.discount} onSave={(d) => { updateLine(l.key, { discount: d }); setEditing(null); focusScan(); }} onCancel={() => { setEditing(null); focusScan(); }} />
                          <button type="button" className="btn danger small" onClick={() => removeLine(l.key)}>Remove item</button>
                        </div>
                      ) : (
                        <button type="button" className="pos-line-btn" onClick={() => setEditing(l.key)}>
                          <b>{l.label}</b>
                          <small>{l.quick ? 'Quick sale, approved by a manager' : l.open ? 'Not in the catalogue' : l.sku}{l.ownDiscount > 0 ? ` · ${discountText(l.discount)} off` : ''}</small>
                        </button>
                      )}
                    </td>
                    {editing !== l.key && (
                      <>
                        <td className="right">
                          <div className="pos-qty pos-qty-inline">
                            <button type="button" onClick={() => (l.qty > 1 ? updateLine(l.key, { qty: l.qty - 1 }) : removeLine(l.key))} aria-label={l.qty > 1 ? 'One less' : 'Remove item'} title={l.qty > 1 ? 'One less' : 'Remove'}>−</button>
                            <span className="num">{l.qty}</span>
                            <button type="button" onClick={() => updateLine(l.key, { qty: Math.min(999, l.qty + 1) })} aria-label="One more" disabled={l.quick || (!l.open && onBill(l.variantId) >= Number(l.stock))} title={!l.open && onBill(l.variantId) >= Number(l.stock) ? `Only ${l.stock} in stock` : 'One more'}>+</button>
                          </div>
                        </td>
                        <td className="right num">{rs(l.unitPrice)}</td>
                        <td className="right num">{l.ownDiscount > 0 && <s>{rs(l.gross)}</s>}{rs(l.net)}
                          <button type="button" className="pos-line-x" onClick={() => removeLine(l.key)} aria-label={`Remove ${l.label}`} title="Remove">×</button>
                        </td>
                      </>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>

      <aside className="pos-right">
        <div className="pos-member">
          {cart.member ? (
            <>
              <div>
                <b>{cart.member.name}</b>
                <small>{cart.member.memberNo} · {cart.member.tier || 'Member'}{cart.member.founding ? ' · Founding' : ''}</small>
                <small>{pts(cart.member.points)} points{cart.member.points >= minRedeem ? `, worth ${rs(cart.member.points)}` : ''}</small>
              </div>
              <button type="button" onClick={() => setMember(null)} disabled={stage !== 'cart'}>Remove</button>
            </>
          ) : (
            <p>No member on this bill. Scan their ticket or type their mobile to earn points.</p>
          )}
        </div>

        <dl className="pos-totals">
          <div><dt>Items</dt><dd className="num">{bill.items}</dd></div>
          <div><dt>Subtotal</dt><dd className="num">{rs(bill.subtotal)}</dd></div>
          {bill.lineDiscounts > 0 && <div><dt>Item discounts</dt><dd className="num">−{rs(bill.lineDiscounts)}</dd></div>}
          {bill.billDiscount > 0 && <div><dt>Bill discount {discountText(cart.billDiscount)}</dt><dd className="num">−{rs(bill.billDiscount)}</dd></div>}
          {pointsOn > 0 && <div><dt>Points</dt><dd className="num">−{rs(pointsOn)}</dd></div>}
          {vatPct > 0 && <div className="pos-vat"><dt>Includes VAT {vatPct}%</dt><dd className="num">{rs(bill.vat)}</dd></div>}
          <div className="pos-total"><dt>To pay</dt><dd className="num">{rs(Math.max(bill.total - pointsOn, 0))}</dd></div>
        </dl>
        {overLimit && <p className="pos-warn">Discounts are {bill.discountPct.toFixed(1)}% of the bill. Staff can give up to {staffMaxDiscountPct}%.</p>}

        {editing === 'bill' && stage === 'cart' && (
          <DiscountEditor title="Bill discount" value={cart.billDiscount} onSave={(d) => { setCart((c) => ({ ...c, billDiscount: d })); setEditing(null); focusScan(); }} onCancel={() => { setEditing(null); focusScan(); }} />
        )}

        <div className="pos-tools">
          <button type="button" onClick={() => setEditing('bill')} disabled={stage !== 'cart' || !cart.lines.length}>Discount <kbd>F4</kbd></button>
          <button type="button" onClick={holdBill} disabled={stage !== 'cart' || !cart.lines.length}>Hold</button>
          <button type="button" onClick={() => setShowHolds((v) => !v)} disabled={stage !== 'cart' || !holds.length}>Holds{holds.length ? ` (${holds.length})` : ''}</button>
          <button type="button" onClick={clearBill} disabled={stage !== 'cart' || (!cart.lines.length && !cart.member)}>Clear</button>
        </div>

        {showHolds && holds.length > 0 && (
          <ul className="pos-holds">
            {holds.map((h) => (
              <li key={h.id}>
                <button type="button" onClick={() => recall(h)}>
                  <span><b>{h.label}</b><small>{new Date(h.at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}</small></span>
                  <span className="num">{rs(h.total)}</span>
                </button>
              </li>
            ))}
          </ul>
        )}

        <button type="button" className="pos-pay" onClick={startPay} disabled={stage !== 'cart' || !cart.lines.length}>
          Pay {cart.lines.length ? rs(Math.max(bill.total - pointsOn, 0)) : ''} <kbd>F8</kbd>
        </button>
      </aside>

      {stage === 'pay' && (
        <PayPanel
          bill={bill}
          cart={cart}
          setCart={setCart}
          pay={pay}
          setPay={setPay}
          terminals={terminals}
          cardTotal={cardTotal}
          st={st}
          pointsOn={pointsOn}
          pointsTooMany={pointsTooMany}
          minRedeem={minRedeem}
          busy={busy}
          message={message}
          autoPrint={autoPrint}
          setAutoPrint={(v) => { setAutoPrint(v); save(PRINT_KEY, v); }}
          onBack={() => { setStage('cart'); flash(null); focusScan(); }}
          onComplete={complete}
        />
      )}

      {quickAsk && (
        <QuickSaleDialog
          categories={categories}
          manager={user.manager}
          onClose={() => { setQuickAsk(false); focusScan(); }}
          onAdd={(q2) => {
            wakeScreen();
            setCart((c) => ({ ...c, lines: [...c.lines, { key: newKey(), quick: true, open: true, categoryId: q2.categoryId, price: q2.price, qty: q2.qty, label: q2.label, name: q2.label, sku: 'QUICK SALE', token: q2.token, discount: null }] }));
            setQuickAsk(false);
            flash(`${q2.label} added, approved by ${q2.approver}.`, 'ok');
            focusScan();
          }}
        />
      )}
      {drawerAsk && <DrawerDialog qzOk={qzOk} onClose={() => { setDrawerAsk(false); focusScan(); }} />}

      {stage === 'done' && done && (
        <div className="pos-overlay">
          <div className="pos-done" role="status">
            <p className="eyebrow">{done.receiptNo} · Paid</p>
            {done.change > 0 ? (
              <>
                <p className="pos-done-label">Change</p>
                <p className="pos-done-big num">{rs(done.change)}</p>
              </>
            ) : (
              <p className="pos-done-big num">{rs(done.total)}</p>
            )}
            {done.member && (
              <p className="pos-done-member">
                {done.member.firstName}
                {done.pointsUsed > 0 && ` used ${pts(done.pointsUsed)} points,`}
                {done.pointsEarned > 0 ? ` earned ${pts(done.pointsEarned)} points.` : ' earned no points on this bill.'}
                {' '}Balance {pts(done.balance)}.
              </p>
            )}
            <div className="pos-done-actions">
              <button type="button" className="reg-next" onClick={nextSale} autoFocus>Next customer</button>
              <button type="button" className="reg-back" onClick={() => window.open(`/pos/receipt/${done.saleId}`, 'bgd-receipt', 'popup,width=420,height=760')}>Print receipt</button>
            </div>
            <small>Enter starts the next bill.</small>
          </div>
        </div>
      )}
    </main>
  );
}

// Sell a code the catalogue does not know: the cashier enters the price from the tag, and a description if
// they like. Shown first, with the price box ready, when a scan matches nothing.
// The most a price typed at the till can be. A longer number is a barcode scanned into the price box.
const MAX_TYPED_PRICE = 999999;

function OpenSkuForm({ sku, qty, first, onAdd, onRescan, title, hideName }) {
  const [price, setPrice] = useState('');
  const [name, setName] = useState('');
  const [err, setErr] = useState('');
  function submit(e) {
    e.preventDefault();
    const raw = price.trim();
    if (raw === '') return;
    // A scanner "types" a tag's barcode and presses Enter: treat it as the next scan, never as a price.
    const bare = raw.replace(/^rs\.?\s*/i, '');
    if (/^\d{7,}$/.test(bare.replace(/[\s,]/g, '')) || /[A-Za-z]/.test(bare)) { setPrice(''); onRescan?.(raw); return; }
    const value = num(raw);
    if (value > MAX_TYPED_PRICE) { setErr(`Rs ${value.toLocaleString('en-LK')} is too much for one item. Check the price on the tag.`); return; }
    onAdd({ sku, price: value, name: name.trim(), qty });
  }
  return (
    <form className={`pos-open-sku${first ? ' first' : ''}`} onSubmit={submit}>
      <p className="pos-results-head">{title || (first ? `${sku} is not in the catalogue. Sell it by its SKU` : `Or sell ${sku} by its SKU`)}{qty > 1 ? `, ${qty} of them` : ''}</p>
      <div className="pos-row">
        <label className="reg-field"><span>Price from the tag (Rs)</span><input value={price} onChange={(e) => setPrice(e.target.value)} inputMode="numeric" placeholder="7,990" autoFocus={first} required /></label>
        {!hideName && <label className="reg-field"><span>Description</span><input value={name} onChange={(e) => setName(e.target.value)} placeholder="Optional, for example Linen shirt" maxLength={120} /></label>}
        <button type="submit" className="btn" disabled={price.trim() === ''}>Add {sku}</button>
      </div>
      {err && <p className="reg-error" role="alert">{err}</p>}
    </form>
  );
}

// Payment: points (with the member's SMS code), card, bank transfer and cash, in any mix.
function PayPanel({ bill, cart, setCart, pay, setPay, terminals, cardTotal, st, pointsOn, pointsTooMany, minRedeem, busy, message, autoPrint, setAutoPrint, onBack, onComplete }) {
  const member = cart.member;
  const canPoints = member && member.points >= minRedeem && member.points > 0;
  const [pointsAsk, setPointsAsk] = useState(() => String(Math.min(member?.points || 0, bill.total)));
  const [code, setCode] = useState('');
  const [pointsMsg, setPointsMsg] = useState('');
  const [pointsBusy, setPointsBusy] = useState(false);
  const cashRef = useRef(null);
  useEffect(() => { cashRef.current?.focus(); }, []);

  const set = (k) => (e) => setPay((p) => ({ ...p, [k]: e.target.value }));
  const due = st.due;
  const nonCash = cardTotal + num(pay.bank);
  // Card machines: with none set up, one plain Card button.
  const machines = terminals.length ? terminals : [{ id: null, name: 'Card', kind: 'CARD' }];
  const addCard = (t) => setPay((p) => {
    const left = Math.max(due - p.cards.reduce((a, c) => a + num(c.amount), 0) - num(p.bank), 0);
    return { ...p, cash: '', cards: [...p.cards, { key: newKey(), terminalId: t.id, name: t.name, kind: t.kind, amount: left ? String(left) : '', cardType: '', last4: '', approval: '' }] };
  });
  const setCard = (key, k) => (e) => setPay((p) => ({ ...p, cards: p.cards.map((c) => (c.key === key ? { ...c, [k]: e.target.value } : c)) }));
  const dropCard = (key) => setPay((p) => ({ ...p, cards: p.cards.filter((c) => c.key !== key) }));
  const cashNeed = Math.max(due - nonCash, 0);
  // Quick cash: exact, then the next round notes above it.
  const quick = [...new Set([cashNeed, Math.ceil(cashNeed / 1000) * 1000, Math.ceil(cashNeed / 5000) * 5000, Math.ceil(cashNeed / 10000) * 10000])].filter((v) => v > 0).slice(0, 4);

  async function sendCode() {
    setPointsBusy(true);
    setPointsMsg('');
    const points = num(pointsAsk);
    if (points > bill.total) { setPointsMsg(`The bill is ${rs(bill.total)}; use up to ${pts(bill.total)} points.`); setPointsBusy(false); return; }
    const r = await tillSendCode(member.id, points);
    setPointsBusy(false);
    if (r.error) { setPointsMsg(r.error); return; }
    setCart((c) => ({ ...c, points: { codeId: r.codeId, points, verified: false } }));
  }

  async function verify() {
    setPointsBusy(true);
    setPointsMsg('');
    const r = await tillVerifyCode(cart.points.codeId, member.id, code);
    setPointsBusy(false);
    if (r.error) {
      setPointsMsg(r.error);
      if (!r.retry) setCart((c) => ({ ...c, points: null }));
      return;
    }
    setCode('');
    setCart((c) => ({ ...c, points: { ...c.points, verified: true } }));
    setTimeout(() => cashRef.current?.focus(), 0);
  }

  const ready = st.short === 0 && st.over === 0 && !pointsTooMany && !busy;

  return (
    <div className="pos-overlay" role="dialog" aria-label="Payment">
      <form className="pos-paybox" onSubmit={(e) => { e.preventDefault(); if (ready) onComplete(); }}>
        <div className="pos-pay-head">
          <div>
            <p className="eyebrow">Payment</p>
            <p className="pos-pay-total num">{rs(due)}</p>
            <small>{bill.items} {bill.items === 1 ? 'item' : 'items'} · bill {rs(bill.total)}{pointsOn > 0 ? `, ${pts(pointsOn)} points` : ''}</small>
          </div>
          <button type="button" className="reg-back" onClick={onBack}>Back <kbd>Esc</kbd></button>
        </div>

        {canPoints && (
          <section className="pos-pay-points">
            <h3>Points <small>{pts(member.points)} available</small></h3>
            {cart.points?.verified ? (
              <p className="pos-points-ok">
                <b>{pts(cart.points.points)} points</b> come off the bill when it is completed.
                <button type="button" className="btn ghost small" onClick={() => setCart((c) => ({ ...c, points: null }))}>Don&rsquo;t use points</button>
              </p>
            ) : cart.points?.codeId ? (
              <div className="pos-row">
                <label className="reg-field"><span>Code {member.firstName} reads out</span><input value={code} onChange={(e) => setCode(e.target.value)} inputMode="numeric" maxLength={6} placeholder="123456" autoFocus autoComplete="one-time-code" /></label>
                <button type="button" className="btn" onClick={verify} disabled={pointsBusy || code.replace(/\D/g, '').length !== 6}>{pointsBusy ? 'Checking' : `Use ${pts(cart.points.points)} points`}</button>
                <button type="button" className="btn ghost" onClick={() => setCart((c) => ({ ...c, points: null }))}>Start again</button>
              </div>
            ) : (
              <div className="pos-row">
                <label className="reg-field"><span>Points to use (1 point = Rs 1)</span><input value={pointsAsk} onChange={(e) => setPointsAsk(e.target.value)} inputMode="numeric" /></label>
                <button type="button" className="btn" onClick={sendCode} disabled={pointsBusy || !num(pointsAsk)}>{pointsBusy ? 'Sending' : 'Text code to member'}</button>
              </div>
            )}
            {pointsMsg && <p className="reg-error" role="alert">{pointsMsg}</p>}
            {pointsTooMany && <p className="reg-error" role="alert">The points are worth more than the bill now. Choose Don&rsquo;t use points and send a code for fewer.</p>}
          </section>
        )}

        <section className="pos-pay-cards">
          <h3>Card and MintPay <small>Put the amount through the machine, then note it here</small></h3>
          <div className="pos-pay-machines">
            {machines.map((t) => (
              <button key={t.id ?? 'card'} type="button" onClick={() => addCard(t)} disabled={pay.cards.length >= 4}>{t.name}</button>
            ))}
          </div>
          {pay.cards.map((c) => (
            <div key={c.key} className="pos-card-line">
              <b className="pos-card-name">{c.name}</b>
              <label className="reg-field"><span>Amount (Rs)</span><input value={c.amount} onChange={setCard(c.key, 'amount')} inputMode="numeric" placeholder="0" autoFocus /></label>
              {c.kind === 'CARD' ? (
                <>
                  <label className="reg-field"><span>Card</span>
                    <select value={c.cardType} onChange={setCard(c.key, 'cardType')}>
                      <option value="">Type</option>
                      {Object.entries(CARD_TYPES).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                    </select>
                  </label>
                  <label className="reg-field"><span>Last 4</span><input value={c.last4} onChange={setCard(c.key, 'last4')} inputMode="numeric" maxLength={4} placeholder="1234" autoComplete="off" /></label>
                  <label className="reg-field"><span>Approval code</span><input value={c.approval} onChange={setCard(c.key, 'approval')} maxLength={12} placeholder="From the slip" autoComplete="off" /></label>
                </>
              ) : (
                <label className="reg-field pos-card-wide"><span>Reference</span><input value={c.approval} onChange={setCard(c.key, 'approval')} maxLength={12} placeholder="Order or reference no." autoComplete="off" /></label>
              )}
              <button type="button" className="pos-card-x" onClick={() => dropCard(c.key)} aria-label={`Remove ${c.name}`}>×</button>
            </div>
          ))}
        </section>
        <section className="pos-pay-grid">
          <label className="reg-field"><span>Bank transfer (Rs)</span><input value={pay.bank} onChange={set('bank')} inputMode="numeric" placeholder="0" /></label>
          <label className="reg-field"><span>Transfer reference</span><input value={pay.bankRef} onChange={set('bankRef')} placeholder="Optional" autoComplete="off" /></label>
        </section>
        <div className="pos-pay-quick">
          <button type="button" onClick={() => setPay((p) => ({ ...p, bank: String(Math.max(due - p.cards.reduce((a, c) => a + num(c.amount), 0), 0)), cash: '' }))}>All by transfer</button>
        </div>

        <section className="pos-pay-cash">
          <label className="reg-field"><span>Cash received (Rs){cashNeed > 0 ? `, ${rs(cashNeed)} in cash` : ''}</span><input ref={cashRef} value={pay.cash} onChange={set('cash')} inputMode="numeric" placeholder={cashNeed ? String(cashNeed) : '0'} disabled={cashNeed === 0} /></label>
          <div className="pos-pay-quick">
            {quick.map((v) => <button key={v} type="button" onClick={() => setPay((p) => ({ ...p, cash: String(v) }))}>{v === cashNeed ? 'Exact' : rs(v)}</button>)}
          </div>
        </section>

        <div className="pos-pay-foot">
          <div className="pos-pay-state">
            {st.over > 0 ? <span className="bad">Card, MintPay and transfer are {rs(st.over)} more than is left to pay.</span>
              : st.short > 0 ? <span className="bad">{rs(st.short)} still to pay</span>
              : st.change > 0 ? <span>Change <b className="num">{rs(st.change)}</b></span>
              : <span>Paid in full</span>}
          </div>
          <label className="check"><input type="checkbox" checked={autoPrint} onChange={(e) => setAutoPrint(e.target.checked)} /> Print receipt</label>
          <button type="submit" className="reg-next" disabled={!ready}>{busy ? 'Saving' : 'Complete sale'}</button>
        </div>
        {message?.tone === 'err' && <p className="reg-error" role="alert">{message.text}</p>}
      </form>
    </div>
  );
}

// "Open drawer" without a sale: the cashier says why, it is logged on the shift, and the drawer opens.
function DrawerDialog({ qzOk, onClose }) {
  const [reason, setReason] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(e) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setErr('');
    // Without QZ Tray the strip window opens now, while the click still counts; closed again if the console says no.
    const w = qzOk ? null : openDrawerWindow();
    const r = await tillOpenDrawer(reason).catch(() => ({ error: 'The console could not be reached. Try again.' }));
    if (r.error) { setBusy(false); w?.close(); setErr(r.error); return; }
    if (qzOk && !(await kickDrawer())) {
      setBusy(false);
      setErr('QZ Tray did not answer, so the drawer stayed shut. Check the QZ icon by the clock, then try again.');
      return;
    }
    setBusy(false);
    onClose();
  }
  return (
    <div className="pos-overlay" role="dialog" aria-label="Open the cash drawer">
      <form className="pos-paybox pos-drawer-box" onSubmit={submit}>
        <div className="pos-pay-head">
          <div><p className="eyebrow">Cash drawer</p><p className="pos-pay-total">Open without a sale</p><small>Recorded on your shift with the reason.</small></div>
          <button type="button" className="reg-back" onClick={onClose}>Cancel</button>
        </div>
        <label className="reg-field"><span>Why</span><input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Change for a customer" autoFocus maxLength={120} /></label>
        <div className="pos-pay-quick">
          {['Change for a customer', 'Cash paid in or out', 'Checking the float'].map((v) => <button key={v} type="button" onClick={() => setReason(v)}>{v}</button>)}
        </div>
        {err && <p className="reg-error" role="alert">{err}</p>}
        <div className="pos-pay-foot"><span /><span /><button type="submit" className="reg-next" disabled={busy || !reason.trim()}>{busy ? 'Opening' : 'Open drawer'}</button></div>
      </form>
    </div>
  );
}

// A tag the catalogue does not know (D Samson tags came without barcodes): find the item once and the scanned
// barcode is saved on it, so the same tag scans straight onto the bill from then on.
function LinkBarcode({ code, onLinked, manager }) {
  const [query, setQuery] = useState('');
  const [items, setItems] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [approveFor, setApproveFor] = useState(null); // an unbranded item waiting for a manager's approval
  async function find(e) {
    e.preventDefault();
    if (!query.trim() || busy) return;
    setBusy(true);
    setErr('');
    const r = await tillSearch(query.trim()).catch(() => ({ matches: [] }));
    setBusy(false);
    const list = r.exact ? [r.exact] : (r.matches || []);
    setItems(list);
    if (!list.length) setErr(`Nothing in the catalogue for "${query.trim()}". Try the code on the tag (for example BS0013) or the name.`);
  }
  async function link(v, token) {
    setBusy(true);
    setErr('');
    // An unbranded item: the sticker is kept as an extra barcode, which a manager has to approve.
    if (v.kind === 'UNBRANDED') {
      const r = await tillLinkUnbranded(v.id, code, token).catch(() => ({ error: 'The console could not be reached. Try again.' }));
      setBusy(false);
      if (r.needApproval) { setApproveFor(v); return; }
      if (r.error) { setErr(r.error); return; }
      onLinked(r.variant);
      return;
    }
    const r = await tillLinkBarcode(v.id, code).catch(() => ({ error: 'The console could not be reached. Try again.' }));
    setBusy(false);
    if (r.error) { setErr(r.error); return; }
    onLinked(r.variant);
  }
  return (
    <div className="pos-link">
      <p className="pos-results-head">Is it one of our items? Find it to save this barcode on it</p>
      <form className="pos-row" onSubmit={find}>
        <label className="reg-field"><span>Code on the tag, or name</span><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="BS0013, HL1543, ARROW…" autoComplete="off" /></label>
        <button type="submit" className="btn ghost" disabled={busy || !query.trim()}>{busy ? 'Finding' : 'Find'}</button>
      </form>
      {items?.length > 0 && (
        <ul>
          {items.map((v) => (
            <li key={v.id}>
              <button type="button" onClick={() => link(v)} disabled={busy}>
                <span><b>{v.label}</b><small>{v.sku}{v.brand ? ` · ${v.brand}` : ''} · {v.stock} in stock{v.barcode ? ` · has barcode ${v.barcode}` : ''}</small></span>
                <span className="num">{rs(v.price)} · Link</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {approveFor && (
        <ManagerApproval
          what={`Link ${code} to ${approveFor.label}`}
          request={{ purpose: 'link_alt', code }}
          onCancel={() => setApproveFor(null)}
          onApproved={(a) => { const v = approveFor; setApproveFor(null); link(v, a.token); }}
        />
      )}
      {manager && <p className="small" style={{ margin: 0 }}>Not in the console yet? <a href={`/admin/unbranded/intake?alt=${encodeURIComponent(code)}`} target="_blank" rel="noopener">Create a new unbranded item</a> with this sticker.</p>}
      {err && <p className="reg-error" role="alert">{err}</p>}
    </div>
  );
}

// One item as a card in the closest-items list and search results: name, size and colour, code, price, stock.
function ItemCard({ v, onPick }) {
  const out = Number(v.stock) <= 0;
  return (
    <button type="button" className={`pos-card${out ? ' out' : ''}`} onClick={onPick}>
      <span className="pos-card-name">{v.name || v.label}</span>
      <span className="pos-card-meta">{[v.size, v.colour].filter(Boolean).join(' · ') || 'One size'}<i>{v.sku}</i></span>
      <span className="pos-card-foot">
        <b className="num">{rs(v.price)}</b>
        <em>{out ? 'No stock' : `${v.stock} in stock`}</em>
      </span>
    </button>
  );
}

// A manager or owner signs in here for one approval; the cashier stays signed in. A manager already at the till
// approves with one tap.
function ManagerApproval({ what, request, onApproved, onCancel, manager }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  async function go(e) {
    e?.preventDefault();
    setBusy(true);
    setErr('');
    const r = await tillApprove(manager ? request : { ...request, email, password }).catch(() => ({ error: 'The console could not be reached. Try again.' }));
    setBusy(false);
    setPassword('');
    if (r.error) { setErr(r.error); return; }
    onApproved(r);
  }
  return (
    <form className="pos-approve" onSubmit={go}>
      <p className="pos-results-head">Manager approval: {what}</p>
      {!manager && (
        <div className="pos-row">
          <label className="reg-field"><span>Manager email</span><input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="off" autoFocus required /></label>
          <label className="reg-field"><span>Password</span><input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" required /></label>
        </div>
      )}
      <div className="pos-row">
        <button type="submit" className="btn" disabled={busy}>{busy ? 'Checking' : manager ? 'Approve' : 'Approve'}</button>
        <button type="button" className="btn ghost" onClick={onCancel}>Cancel</button>
      </div>
      {err && <p className="reg-error" role="alert">{err}</p>}
    </form>
  );
}

// Quick sale: an untagged unbranded item sold by category and price, with a manager's approval. It is flagged on
// the bill and in reports, and no stock moves (an untagged item has no stock record).
function QuickSaleDialog({ categories, manager, onAdd, onClose }) {
  const [categoryId, setCategoryId] = useState('');
  const [price, setPrice] = useState('');
  const [qty, setQty] = useState('1');
  const [step, setStep] = useState('details');
  const n = Math.round(Number(String(price).replace(/[^\d]/g, '')) || 0);
  const ready = categoryId && n > 0 && n <= 999999;
  return (
    <div className="pos-overlay" role="dialog" aria-label="Quick sale">
      <div className="pos-paybox pos-drawer-box">
        <div className="pos-pay-head">
          <div><p className="eyebrow">Quick sale</p><p className="pos-pay-total">Untagged unbranded item</p><small>Needs a manager. Flagged in reports.</small></div>
          <button type="button" className="reg-back" onClick={onClose}>Cancel</button>
        </div>
        {step === 'details' ? (
          <form onSubmit={(e) => { e.preventDefault(); if (ready) setStep('approve'); }} className="pos-approve">
            <label className="reg-field"><span>Category</span>
              <select value={categoryId} onChange={(e) => setCategoryId(e.target.value)} autoFocus required>
                <option value="">Choose…</option>
                {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </label>
            <div className="pos-row">
              <label className="reg-field"><span>Price (Rs)</span><input value={price} onChange={(e) => setPrice(e.target.value)} inputMode="numeric" placeholder="1,500" required /></label>
              <label className="reg-field"><span>Quantity</span><input value={qty} onChange={(e) => setQty(e.target.value.replace(/\D/g, '').slice(0, 2))} inputMode="numeric" required /></label>
            </div>
            <div className="pos-row"><button type="submit" className="reg-next" disabled={!ready}>Next: approval</button></div>
          </form>
        ) : (
          <ManagerApproval
            manager={manager}
            what={`${categories.find((c) => String(c.id) === String(categoryId))?.name} at Rs ${n.toLocaleString('en-LK')} x ${Math.max(1, Number(qty) || 1)}`}
            request={{ purpose: 'quick_sale', categoryId: Number(categoryId), price: n, qty: Math.max(1, Number(qty) || 1) }}
            onCancel={() => setStep('details')}
            onApproved={(a) => onAdd({ categoryId: Number(categoryId), price: a.price, qty: a.qty, label: a.label, token: a.token, approver: a.approver })}
          />
        )}
      </div>
    </div>
  );
}
