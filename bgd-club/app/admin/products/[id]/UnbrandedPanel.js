import Link from 'next/link';
import { q } from '@/lib/db';
import { FLOORS, listCategories } from '@/lib/unbranded';
import { updateStyleAction, duplicateStyleAction, linkAlternateAction, removeAlternateAction, queueLabelsAction } from '../../unbranded/actions';
import PhotoField from './PhotoField';

// An unbranded style on its product page: style details (owner edits prices), every size/colour's barcodes
// (the in-store EAN-13 and any old stickers), linking an old sticker, reprinting labels, duplicating the style.
export default async function UnbrandedPanel({ p, variants, owner, manager }) {
  const [cats, { rows: codes }] = await Promise.all([
    listCategories({ all: true }),
    q('SELECT b.* FROM variant_barcodes b JOIN product_variants v ON v.id = b.variant_id WHERE v.product_id = $1 ORDER BY b.kind DESC, b.id', [p.id]),
  ]);
  const byVariant = new Map();
  for (const c of codes) byVariant.set(c.variant_id, [...(byVariant.get(c.variant_id) || []), c]);
  return (
    <>
      <div className="card form">
        <div className="actions" style={{ justifyContent: 'space-between' }}>
          <h2 style={{ margin: 0 }}>Unbranded style {String(p.style_no).padStart(4, '0')}</h2>
          {manager && (
            <div className="actions">
              <Link className="btn small" href={`/admin/unbranded/intake?style=${p.id}`}>Add stock</Link>
              <form action={duplicateStyleAction}><input type="hidden" name="id" value={p.id} /><button className="btn ghost small" type="submit">Duplicate style</button></form>
            </div>
          )}
        </div>
        {owner ? (
          <form action={updateStyleAction} className="form">
            <input type="hidden" name="id" value={p.id} />
            <div className="form cols">
              <div className="field"><label htmlFor="ub-name">Style name</label><input id="ub-name" name="name" defaultValue={p.name} required /></div>
              <div className="field"><label htmlFor="ub-cat">Category</label>
                <select id="ub-cat" name="category_id" defaultValue={p.category_id || ''}>{cats.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.code})</option>)}</select>
              </div>
              <div className="field"><label htmlFor="ub-floor">Floor</label>
                <select id="ub-floor" name="floor" defaultValue={p.floor || ''}><option value="">Not set</option>{Object.entries(FLOORS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
              </div>
            </div>
            <div className="form cols">
              <div className="field"><label htmlFor="ub-price">Selling price (Rs)</label><input id="ub-price" name="price" inputMode="numeric" defaultValue={p.price} required /><div className="hint">For every size and colour without its own price. Changes are logged.</div></div>
              <div className="field"><label htmlFor="ub-cost">Cost (Rs)</label><input id="ub-cost" name="cost" inputMode="numeric" defaultValue={p.cost || ''} /></div>
            </div>
            <PhotoField current={p.photo} />
            <label className="check"><input type="checkbox" name="active" defaultChecked={p.active} /> On sale (shown at the till)</label>
            <div className="actions"><button className="btn" type="submit">Save style</button></div>
          </form>
        ) : (
          <p className="small" style={{ margin: 0 }}>{p.category} · {FLOORS[p.floor] || 'Floor not set'}{p.photo && <img src={p.photo} alt="" className="ub-photo" />}</p>
        )}
      </div>

      <div className="card">
        <h2>Barcodes</h2>
        <p className="small muted" style={{ marginTop: -6 }}>The in-store barcode is on every label. Old-system stickers linked here scan as the same item.</p>
        <div className="table-scroll">
          <table className="t">
            <thead><tr><th>Size · colour</th><th>SKU</th><th>Barcodes</th>{manager && <th>Link an old sticker</th>}{manager && <th>Reprint</th>}</tr></thead>
            <tbody>
              {variants.map((v) => (
                <tr key={v.id}>
                  <td>{[v.size, v.colour].filter(Boolean).join(' · ') || 'One size'}<div className="small muted">{v.stock} in stock</div></td>
                  <td className="num small">{v.sku}</td>
                  <td className="small">
                    {(byVariant.get(v.id) || []).map((b) => (
                      <div key={b.id} className="num">
                        {b.code} <span className="muted">{b.kind === 'PRIMARY' ? 'in-store' : 'old sticker'}</span>
                        {owner && b.kind === 'ALTERNATE' && (
                          <form action={removeAlternateAction} style={{ display: 'inline' }}>
                            <input type="hidden" name="product_id" value={p.id} /><input type="hidden" name="barcode_id" value={b.id} />
                            <button className="pos-card-x" type="submit" title="Stop this sticker scanning as this item" aria-label={`Unlink ${b.code}`}>×</button>
                          </form>
                        )}
                      </div>
                    ))}
                  </td>
                  {manager && (
                    <td>
                      <form action={linkAlternateAction} className="actions">
                        <input type="hidden" name="product_id" value={p.id} /><input type="hidden" name="variant_id" value={v.id} />
                        <input name="code" placeholder="Scan the old sticker" autoComplete="off" required style={{ width: 170 }} />
                        <button className="btn ghost small" type="submit">Link</button>
                      </form>
                    </td>
                  )}
                  {manager && (
                    <td>
                      <form action={queueLabelsAction} className="actions">
                        <input type="hidden" name="product_id" value={p.id} /><input type="hidden" name="variant_id" value={v.id} />
                        <input name="qty" inputMode="numeric" defaultValue="1" style={{ width: 50 }} aria-label="How many labels" />
                        <button className="btn ghost small" type="submit">Queue</button>
                      </form>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {manager && <p className="small" style={{ marginBottom: 0 }}><Link href="/pos/labels/queue" target="_blank">Labels to print</Link></p>}
      </div>
    </>
  );
}
