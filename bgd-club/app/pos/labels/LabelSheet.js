import { rs } from '@/lib/format';
import { code128Svg, code128ForPrinter } from '@/lib/barcode';
import { codeQrSvg } from '@/lib/qr';

// Price tags: name, price, size and colour, and the item's barcode (its maker's number barcode, or the shop
// barcode). Layouts:
//   zebra       38 x 23 mm stickers, two across with a 3 mm gap, on the Zebra label printer (203 dpi): each
//               printed page is one row of two, 77.5 x 26 mm. Barcodes are sized to whole printer dots.
//   receipt     72 mm tags one under the next on the receipt printer, with a barcode.
//   receipt-qr  the same with a QR code.
// labels: [{ key, name, variant, price, code, sku }]
export default async function LabelSheet({ labels, layout = 'zebra' }) {
  const art = new Map();
  for (const l of labels) {
    if (art.has(l.code)) continue;
    if (layout === 'zebra') art.set(l.code, code128ForPrinter(l.code)?.svg || '');
    else if (layout === 'receipt-qr') art.set(l.code, await codeQrSvg(l.code));
    else art.set(l.code, code128Svg(l.code));
  }

  if (layout === 'zebra') {
    const rows = [];
    for (let i = 0; i < labels.length; i += 2) rows.push(labels.slice(i, i + 2));
    return (
      <div className="zsheet">
        {rows.map((row) => (
          <section key={row[0].key} className="zrow">
            {row.map((l, i) => (
              <article key={l.key} className={`zlabel${i ? ' zright' : ''}`}>
                <p className="zname">{l.name}</p>
                <div className="zmid">
                  <span className="zprice">{rs(l.price)}</span>
                  {l.variant && <span className="zvar">{l.variant}</span>}
                </div>
                <div className="zbars" dangerouslySetInnerHTML={{ __html: art.get(l.code) }} />
                <p className="zcode">{l.code}{l.sku && l.sku !== l.code ? ` · ${l.sku}` : ''}</p>
              </article>
            ))}
          </section>
        ))}
      </div>
    );
  }

  return (
    <div className="labels">
      {labels.map((l) => (
        layout === 'receipt-qr' ? (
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
            <p className="label-code">{l.code}{l.sku && l.sku !== l.code ? ` · ${l.sku}` : ''}</p>
          </article>
        )
      ))}
    </div>
  );
}
