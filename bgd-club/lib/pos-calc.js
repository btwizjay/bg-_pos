// Bill arithmetic for the point of sale. Pure functions with no database, so the till (live totals on the
// cashier's and the customer's screen) and the server (which recalculates every bill from the database
// prices before saving it) work a bill out exactly the same way. Whole rupees throughout.

export const PAY_METHODS = { CASH: 'Cash', CARD: 'Card', BANK: 'Bank transfer', POINTS: 'Points' };
export const CARD_TYPES = { VISA: 'Visa', MASTERCARD: 'Mastercard', AMEX: 'Amex', UNIONPAY: 'UnionPay', JCB: 'JCB', OTHER: 'Other card' };

// What a card or provider payment shows on receipts and reports: "Sampath · Visa ••1234 · Appr 0451".
export function cardLabel(p, terminalName = p?.terminal_name) {
  const bits = [terminalName || 'Card'];
  if (p?.card_type) bits.push(`${CARD_TYPES[p.card_type] || p.card_type}${p.card_last4 ? ` ••${p.card_last4}` : ''}`);
  else if (p?.card_last4) bits.push(`••${p.card_last4}`);
  if (p?.approval_code) bits.push(`Appr ${p.approval_code}`);
  return bits.join(' · ');
}

// A discount as the cashier entered it: { type: 'pct' | 'rs', value }. Returns rupees off `base`.
export function discountAmount(d, base) {
  const value = Math.max(Number(d?.value) || 0, 0);
  if (!value || base <= 0) return 0;
  if (d.type === 'pct') return Math.min(Math.round((base * Math.min(value, 100)) / 100), base);
  return Math.min(Math.round(value), base);
}

// Shares `amount` across `weights` in proportion, in whole rupees that add up exactly (largest remainder).
export function allocate(amount, weights) {
  const total = weights.reduce((a, w) => a + w, 0);
  if (!amount || total <= 0) return weights.map(() => 0);
  const raw = weights.map((w) => (amount * w) / total);
  const out = raw.map(Math.floor);
  let left = amount - out.reduce((a, v) => a + v, 0);
  const order = raw.map((r, i) => [r - Math.floor(r), i]).sort((a, b) => b[0] - a[0]);
  for (let k = 0; left > 0 && k < order.length; k++, left--) out[order[k][1]]++;
  return out;
}

// lines: [{ qty, unitPrice, discount? }], billDiscount: { type, value } | null, vatPct: number.
// Returns every line with its own discount, its share of the bill discount and its total, plus the bill totals.
export function priceBill(lines, billDiscount, vatPct = 0) {
  const priced = lines.map((l) => {
    const qty = Math.max(Math.floor(Number(l.qty) || 0), 0);
    const gross = qty * Math.max(Math.round(Number(l.unitPrice) || 0), 0);
    const own = discountAmount(l.discount, gross);
    return { ...l, qty, gross, ownDiscount: own, net: gross - own };
  });
  const subtotal = priced.reduce((a, l) => a + l.gross, 0);
  const afterLines = priced.reduce((a, l) => a + l.net, 0);
  const billOff = discountAmount(billDiscount, afterLines);
  const shares = allocate(billOff, priced.map((l) => l.net));
  const out = priced.map((l, i) => ({ ...l, discount: l.ownDiscount + shares[i], total: l.net - shares[i] }));
  const total = afterLines - billOff;
  const discount = subtotal - total;
  const vat = vatPct > 0 ? Math.round((total * vatPct) / (100 + vatPct)) : 0;
  return {
    lines: out,
    subtotal,
    lineDiscounts: subtotal - afterLines,
    billDiscount: billOff,
    discount,
    total,
    vat,
    items: out.reduce((a, l) => a + l.qty, 0),
    discountPct: subtotal > 0 ? (discount * 100) / subtotal : 0,
  };
}

// How a bill of `total` is settled. points: points spent (worth Rs 1 each); card, bank: amounts on those;
// cashTendered: notes handed over. Cash covers whatever is left after points, card and bank.
// Returns { due, cash, change, short, over } where short > 0 means not paid in full and over > 0 means card and
// bank together are more than the bill (cash cannot be given back for a card payment).
export function settle(total, { points = 0, card = 0, bank = 0, cashTendered = 0 } = {}) {
  const p = Math.max(Math.round(points) || 0, 0);
  const c = Math.max(Math.round(card) || 0, 0);
  const b = Math.max(Math.round(bank) || 0, 0);
  const t = Math.max(Math.round(cashTendered) || 0, 0);
  const due = Math.max(total - p, 0);
  const over = Math.max(c + b - due, 0);
  const cash = Math.max(due - c - b, 0);
  const short = Math.max(cash - t, 0);
  const change = Math.max(t - cash, 0);
  return { due, cash, change, short, over };
}

// Receipt numbers: INV-000123 for a bill, RTN-000124 for a return. Both use the sale id.
export function receiptNo(sale) {
  const id = typeof sale === 'object' ? sale.id : sale;
  const kind = typeof sale === 'object' ? sale.kind : 'SALE';
  return `${kind === 'RETURN' ? 'RTN' : 'INV'}-${String(id).padStart(6, '0')}`;
}

// "INV-000123", "inv123" or "123" back to 123. Null when it is not a receipt number.
export function parseReceiptNo(text) {
  const m = /^\s*(?:(?:INV|RTN)-?)?0*(\d{1,9})\s*$/i.exec(String(text || ''));
  return m ? Number(m[1]) : null;
}

// "Oversized Tee · M · Black"
export function variantLabel(v) {
  return [v.name, v.size, v.colour].filter(Boolean).join(' · ');
}

// Shop barcodes. Every variant has one, worked out from its id: 2, the id in 10 digits, and a check digit,
// for example 200000004235. It is a valid in-store UPC-A number (prefix 2 is reserved for a shop's own
// codes, so it never clashes with a maker's barcode) and prints as a short, thick barcode at 203 dpi.
function upcCheck(eleven) {
  let sum = 0;
  for (let i = 0; i < 11; i++) sum += Number(eleven[i]) * (i % 2 === 0 ? 3 : 1);
  return String((10 - (sum % 10)) % 10);
}
export function shopCode(variantId) {
  const body = `2${String(variantId).padStart(10, '0')}`;
  return body + upcCheck(body);
}
// The variant id in a shop barcode, or null if `code` is not one (wrong shape or check digit).
export function variantIdFromShopCode(code) {
  const c = String(code || '').trim();
  if (!/^2\d{11}$/.test(c) || upcCheck(c.slice(0, 11)) !== c[11]) return null;
  const id = Number(c.slice(1, 11));
  return id > 0 ? id : null;
}
// The code a price tag carries: the maker's barcode when it is all digits (a UPC or EAN prints compactly),
// otherwise the shop barcode.
export function tagCode(v) {
  const b = String(v?.barcode || '');
  return /^\d{8,14}$/.test(b) && b.length % 2 === 0 ? b : shopCode(v.id);
}
