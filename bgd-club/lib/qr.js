import QRCode from 'qrcode';

export function joinUrl() {
  const base = (process.env.SITE_URL || 'http://localhost:3000').replace(/\/+$/, '');
  return `${base}/join`;
}

export async function qrSvg({ inverted = false } = {}) {
  return QRCode.toString(joinUrl(), {
    type: 'svg',
    errorCorrectionLevel: 'H',
    margin: 2,
    color: inverted ? { dark: '#FFFFFFFF', light: '#100F0DFF' } : { dark: '#100F0DFF', light: '#FFFFFFFF' },
  });
}

export async function qrPng({ inverted = false, size = 2000 } = {}) {
  return QRCode.toBuffer(joinUrl(), {
    type: 'png',
    errorCorrectionLevel: 'H',
    margin: 2,
    width: size,
    color: inverted ? { dark: '#FFFFFFFF', light: '#100F0DFF' } : { dark: '#100F0DFF', light: '#FFFFFFFF' },
  });
}

// A member's own code for the printed ticket: just the member number (e.g. BGD-0012), which the Zebra
// scanner types into the Counter search. Black on white, sized for a thermal printer.
export async function memberQrSvg(memberNo) {
  return QRCode.toString(memberNo, { type: 'svg', errorCorrectionLevel: 'M', margin: 0, color: { dark: '#000000FF', light: '#FFFFFFFF' } });
}

// Any short code as a QR for the receipt printer or a shelf label: a receipt number (INV-000123, scanned at
// Returns) or an item's barcode or SKU (scanned at the till).
export async function codeQrSvg(text) {
  return QRCode.toString(String(text), { type: 'svg', errorCorrectionLevel: 'M', margin: 0, color: { dark: '#000000FF', light: '#FFFFFFFF' } });
}
