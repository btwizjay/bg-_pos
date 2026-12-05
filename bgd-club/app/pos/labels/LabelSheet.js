import { rs } from '@/lib/format';
import { code128Svg } from '@/lib/barcode';
import { codeQrSvg } from '@/lib/qr';

// Price tags: name, size and colour, price, and the item's barcode (its own barcode, or the SKU when it has
// none). Code 128 by default, which every scanner reads; a QR code if asked. One 72 mm tag under the next,
// for the receipt printer or a label printer.
// labels: [{ key, name, variant, price, code }]
export default async function LabelSheet({ labels, kind = 'bar' }) {
  const art = new Map();
  for (const l of labels) {
    if (!art.has(l.code)) art.set(l.code, kind === 'qr' ? await codeQrSvg(l.code) : code128Svg(l.code));
  }
  return (
    <div className="labels">
      {labels.map((l) => (
        kind === 'qr' ? (
          <article key={l.key} className="label">
            <div className="label-qr" dangerouslySetInnerHTML={{ __html: art.get(l.code) }} />
            <div className="label-text">
              <p className="label-shop">Branded Gallery Dept.</p>
              <p className="label-name">{l.name}</p>
              <p className="label-var">{l.variant}</p>
              <p className="label-price">{rs(l.price)}</p>
              <p className="label-code">{l.code}</p>
            </div>
          </article>
        ) : (
          <article key={l.key} className="label label-bar">
            <div className="label-top">
              <div className="label-text">
                <p className="label-shop">Branded Gallery Dept.</p>
                <p className="label-name">{l.name}</p>
              </div>
              <div className="label-right">
                <p className="label-price">{rs(l.price)}</p>
                {l.variant && <p className="label-var">{l.variant}</p>}
              </div>
            </div>
            <div className="label-bars" dangerouslySetInnerHTML={{ __html: art.get(l.code) }} />
            <p className="label-code">{l.code}</p>
          </article>
        )
      ))}
    </div>
  );
}
