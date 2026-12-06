import { code128Widths } from './barcode';

// Price stickers in ZPL, the Zebra's own language, sent straight to the printer (through QZ Tray) so nothing
// depends on the browser's page size. 203 dpi = 8 dots per mm. One ZPL label per row of stickers: two 38 x 23 mm
// stickers side by side, 3 mm apart. The Zebra draws the barcode itself (Code 128, numbers in subset C, 2 dots
// per module, about 25 mm wide and 6.5 mm tall) and finds each row by the gap between stickers.
//
// labels: [{ name, variant, price, code, sku }], price in rupees. nudge: { x, y, gap } in mm.
const DOT = 8;
const STICKER_W = 38 * DOT; // 304
const STICKER_H = 23 * DOT; // 184
const PAD = 2 * DOT;
const LINER_W = 80 * DOT; // the backing paper; the stickers sit 0.5 mm in from its edge
const EDGE = 4;
const DARKER = 10;

// Field text: ^ and ~ are ZPL commands and _ starts a hex escape (with ^FH), so those three are escaped.
function field(s) {
  return String(s ?? '').replace(/[\r\n]+/g, ' ').replace(/_/g, '_5F').replace(/\^/g, '_5E').replace(/~/g, '_7E');
}
const rupees = (n) => `Rs ${Math.round(Number(n) || 0).toLocaleString('en-US')}`;

function sticker(l, x0) {
  const inner = STICKER_W - PAD * 2;
  const code = String(l.code || '');
  const under = l.sku && l.sku !== code ? `${code}  ${l.sku}` : code;
  // Unbranded items: the store name on top, the name on one line, and an EAN-13 symbol the Zebra draws itself
  // (2 dots per module, 95 modules = 23.75 mm).
  if (l.store && /^\d{13}$/.test(code)) {
    const barX = x0 + Math.round((STICKER_W - 95 * 2) / 2);
    return [
      `^FO${x0 + PAD},10^A0N,14,13^FB${inner},1,0,L^FH^FD${field(l.store)}^FS`,
      `^FO${x0 + PAD},28^A0N,22,20^FB${inner},1,0,L^FH^FD${field(l.name)}^FS`,
      `^FO${x0 + PAD},56^A0N,30,26^FH^FD${field(rupees(l.price))}^FS`,
      l.variant ? `^FO${x0 + PAD + 150},60^A0N,24,18^FB${inner - 150},1,0,R^FH^FD${field(String(l.variant).slice(0, 13))}^FS` : '',
      `^FO${barX},92^BY2^BEN,42,N,N^FD${code.slice(0, 12)}^FS`,
      `^FO${x0 + PAD},158^A0N,18,12^FB${inner},1,0,C^FH^FD${field(under)}^FS`,
    ].filter(Boolean).join('\n');
  }
  const numeric = /^\d+$/.test(code) && code.length % 2 === 0;
  const modules = [...code128Widths(code)].reduce((a, w) => a + Number(w), 0);
  const module = modules * 2 <= inner + PAD ? 2 : 1;
  const barX = x0 + Math.max(0, Math.round((STICKER_W - modules * module) / 2));
  return [
    `^FO${x0 + PAD},16^A0N,22,20^FB${inner},2,2,L^FH^FD${field(l.name)}^FS`,
    `^FO${x0 + PAD},64^A0N,30,26^FH^FD${field(rupees(l.price))}^FS`,
    // Size and colour to the right of the price, kept short enough never to run into it.
    l.variant ? `^FO${x0 + PAD + 150},68^A0N,24,18^FB${inner - 150},1,0,R^FH^FD${field(String(l.variant).slice(0, 13))}^FS` : '',
    `^FO${barX},102^BY${module},3,52^BCN,52,N,N,N^FD${numeric ? '>;' : '>:'}${field(code)}^FS`,
    `^FO${x0 + PAD},158^A0N,20,17^FB${inner},1,0,C^FH^FD${field(under)}^FS`,
  ].filter(Boolean).join('\n');
}

export function stickersZpl(labels, nudge = {}) {
  const dx = Math.round((Number(nudge.x) || 0) * DOT);
  const dy = Math.round((Number(nudge.y) || 0) * DOT);
  const gap = Math.round((nudge.gap ?? 3) * DOT);
  const left = Math.max(0, EDGE + dx);
  const right = Math.max(0, EDGE + dx + STICKER_W + gap);
  const width = Math.max(LINER_W, right + STICKER_W);
  const rows = [];
  for (let i = 0; i < labels.length; i += 2) {
    const pair = labels.slice(i, i + 2);
    rows.push([
      '^XA',
      '^CI28',
      '^MNY',
      // Darker (+10 on the printer's own setting) and slower (2 inches a second), so small text prints in full.
      `^MD${DARKER}`,
      '^PR2,2,2',
      `^PW${width}`,
      `^LL${STICKER_H}`,
      `^LH0,${Math.max(0, dy)}`,
      sticker(pair[0], left),
      pair[1] ? sticker(pair[1], right) : '',
      '^PQ1',
      '^XZ',
    ].filter(Boolean).join('\n'));
  }
  return rows.join('\n');
}
