// Code 128 barcodes as SVG, for price tags. Every barcode scanner reads Code 128, laser and camera alike, and
// it carries any SKU or barcode as typed. A code of digits only (an even count, 4 or more, such as a UPC) uses
// the compact numeric set C; anything else set B.

// Bar and space widths of each symbol, in modules: value 0 to 105, then the stop symbol.
const P = (
  '212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 122231 113222 '
  + '123122 123221 223211 221132 221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 212123 212321 '
  + '232121 111323 131123 131321 112313 132113 132311 211313 231113 231311 112133 112331 132131 113123 113321 133121 '
  + '313121 211331 231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 314111 221411 431111 111224 '
  + '111422 121124 121421 141122 141221 112214 112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 '
  + '111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 214121 412121 111143 111341 131141 114113 '
  + '114311 411113 411311 113141 114131 311141 411131 211412 211214 211232'
).split(' ');
const STOP = '2331112';
const START_B = 104;
const START_C = 105;

// The symbol values for `text`, start and check symbol included, or null if it cannot be encoded.
export function code128Values(text) {
  const s = String(text ?? '');
  if (!s || s.length > 48) return null;
  let values;
  if (/^\d+$/.test(s) && s.length >= 4 && s.length % 2 === 0) {
    values = [START_C];
    for (let i = 0; i < s.length; i += 2) values.push(Number(s.slice(i, i + 2)));
  } else {
    values = [START_B];
    for (const ch of s) {
      const c = ch.charCodeAt(0);
      if (c < 32 || c > 126) return null;
      values.push(c - 32);
    }
  }
  const check = values.reduce((sum, v, i) => sum + v * (i === 0 ? 1 : i), 0) % 103;
  return [...values, check];
}

// The barcode as an SVG string that stretches to its box, or '' if the code cannot be encoded.
// Quiet zones of 10 modules are included on both sides.
export function code128Svg(text) {
  const values = code128Values(text);
  if (!values) return '';
  const widths = values.map((v) => P[v]).join('') + STOP;
  let x = 10;
  let rects = '';
  for (let i = 0; i < widths.length; i++) {
    const w = Number(widths[i]);
    if (i % 2 === 0) rects += `<rect x="${x}" y="0" width="${w}" height="40"/>`;
    x += w;
  }
  const total = x + 10;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} 40" preserveAspectRatio="none" shape-rendering="crispEdges" role="img" aria-label="Barcode ${String(text).replace(/[<>&"]/g, '')}"><rect width="${total}" height="40" fill="#fff"/><g fill="#000">${rects}</g></svg>`;
}

// Bar and space widths of the whole symbol (start to stop, no quiet zones), as a string of module counts.
export function code128Widths(text) {
  const values = code128Values(text);
  return values ? values.map((v) => P[v]).join('') + STOP : '';
}

// A barcode sized for a thermal printer: every module a whole number of printer dots, so each bar prints at
// exactly its width (a bar of 1.5 dots would print as 1 or 2 and scanners misread it). Uses as many dots per
// module as fit in `targetMm`; a long code that does not fit at even one dot per module may grow to `maxMm`.
// No quiet zones: the label's white margin around it serves. Returns { svg, widthMm, dots } or null.
export function code128ForPrinter(text, { dpi = 203, targetMm = 27, maxMm = 34, heightMm = 8 } = {}) {
  const widths = code128Widths(text);
  if (!widths) return null;
  const modules = [...widths].reduce((a, w) => a + Number(w), 0);
  const dotMm = 25.4 / dpi;
  const perModule = Math.max(1, Math.floor(targetMm / dotMm / modules));
  const dots = modules * perModule;
  if (dots * dotMm > maxMm + 1e-9) return null;
  let x = 0;
  let rects = '';
  for (let i = 0; i < widths.length; i++) {
    const w = Number(widths[i]) * perModule;
    if (i % 2 === 0) rects += `<rect x="${x}" y="0" width="${w}" height="1"/>`;
    x += w;
  }
  const widthMm = dots * dotMm;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${widthMm.toFixed(4)}mm" height="${heightMm}mm" viewBox="0 0 ${dots} 1" preserveAspectRatio="none" shape-rendering="crispEdges" role="img" aria-label="Barcode ${String(text).replace(/[<>&"]/g, '')}"><g fill="#000">${rects}</g></svg>`;
  return { svg, widthMm, dots, perModule };
}
