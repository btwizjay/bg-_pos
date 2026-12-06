import Link from 'next/link';
import { notFound } from 'next/navigation';
import { q } from '@/lib/db';
import { requireUser, isManager } from '@/lib/auth';
import { rs, dateTime } from '@/lib/format';
import { receiptNo, tagCode } from '@/lib/pos-calc';
import { grnNo } from '@/lib/grn';
import { saveProduct, saveVariant, changeStock, deleteProduct } from '../actions';
import Flash from '../../Flash';
import UnbrandedPanel from './UnbrandedPanel';

export const metadata = { title: 'Product | Branded Gallery Dept. Console' };

const MOVE = { SALE: 'Sold', RETURN: 'Returned', RECEIVE: 'Received', ADJUST: 'Count', VOID: 'Bill voided' };

// One product: its details (owner), each variant with its SKU, barcode, price and stock, deliveries and counts,
// and the latest stock changes.
export default async function Product({ params, searchParams }) {
  const user = await requireUser();
  const id = Number((await params).id);
  if (!Number.isInteger(id)) notFound();
  const sp = await searchParams;
  const [{ rows }, { rows: variants }, { rows: moves }, { rows: sold }] = await Promise.all([
    q('SELECT * FROM products WHERE id = $1', [id]),
    q('SELECT * FROM product_variants WHERE product_id = $1 ORDER BY active DESC, id', [id]),
    q(`SELECT m.*, v.sku, v.size, v.colour, u.name AS by_name, s.kind AS sale_kind FROM stock_moves m JOIN product_variants v ON v.id = m.variant_id
       LEFT JOIN users u ON u.id = m.created_by LEFT JOIN sales s ON s.id = m.sale_id WHERE v.product_id = $1 ORDER BY m.created_at DESC, m.id DESC LIMIT 40`, [id]),
    q(`SELECT COALESCE(sum(i.qty), 0)::int AS units, COALESCE(sum(i.total), 0)::bigint AS revenue FROM sale_items i JOIN sales s ON s.id = i.sale_id
       JOIN product_variants v ON v.id = i.variant_id WHERE v.product_id = $1 AND s.kind = 'SALE' AND s.status = 'DONE' AND s.created_at > now() - interval '30 days'`, [id]),
  ]);
  const p = rows[0];
  if (!p) notFound();
  const owner = user.role === 'OWNER';
  // Managers take in deliveries; cashiers only see stock.
  const manager = isManager(user);
  const S = sold[0];

  return (
    <>
      <div className="page-head">
        <div>
          <h1>{p.name}</h1>
          <p>{[p.brand, p.category].filter(Boolean).join(' · ') || 'No brand or category'}{!p.active && ' · Off sale'} · {S.units} sold in the last 30 days{owner ? `, ${rs(S.revenue)}` : ''}</p>
        </div>
        <div className="actions">
          <Link className="btn ghost" href={`/pos/labels/${id}`} target="_blank">Print labels</Link>
          <Link className="btn ghost" href="/admin/products">Back to products</Link>
        </div>
      </div>
      <Flash ok={sp.ok} err={sp.err} />
      {p.note && <p className="product-note" role="note"><b>Note</b> {p.note}</p>}

      {p.kind === 'UNBRANDED' && <UnbrandedPanel p={p} variants={variants} owner={owner} manager={manager} />}

      {owner && p.kind !== 'UNBRANDED' && (
        <form action={saveProduct} className="card form">
          <input type="hidden" name="id" value={p.id} />
          <h2 style={{ margin: 0 }}>Details</h2>
          <div className="form cols">
            <div className="field"><label htmlFor="name">Name</label><input id="name" name="name" defaultValue={p.name} required /></div>
            <div className="field"><label htmlFor="brand">Brand</label><input id="brand" name="brand" defaultValue={p.brand} /></div>
            <div className="field"><label htmlFor="category">Category</label><input id="category" name="category" defaultValue={p.category} /></div>
            <div className="field"><label htmlFor="price">Selling price (Rs)</label><input id="price" name="price" inputMode="numeric" defaultValue={p.price} required /><div className="hint">For every variant without its own price.</div></div>
            <div className="field"><label htmlFor="cost">Cost (Rs)</label><input id="cost" name="cost" inputMode="numeric" defaultValue={p.cost} /></div>
          </div>
          <div className="field"><label htmlFor="note">Note</label><input id="note" name="note" defaultValue={p.note || ''} placeholder="Something to check later, for example with the supplier" maxLength={500} /><div className="hint">Shown at the top of this page and flagged on the Products list. Clear it when it is done.</div></div>
          <label className="check"><input type="checkbox" name="active" defaultChecked={p.active} /> On sale (shown at the till)</label>
          <div className="actions"><button className="btn" type="submit">Save details</button></div>
        </form>
      )}

      <div className="card">
        <h2>Variants</h2>
        <div className="vars">
          {variants.length === 0 && <p className="small muted">No variants. Add one below to sell this product.</p>}
          {variants.map((v) => (
            <div key={v.id} className={`var${v.active ? '' : ' off'}`}>
              <div className="var-head">
                <b>{[v.size, v.colour].filter(Boolean).join(' · ') || 'One size'}</b>
                <span className="num">{v.sku}</span>
                <span className="num muted">{v.barcode || 'No maker barcode'}{tagCode(v) !== v.barcode && <> · tag {tagCode(v)}</>}</span>
                <span className="num">{rs(v.price ?? p.price)}{v.price !== null && <small className="muted"> own price</small>}</span>
                <span className={`num var-stock${v.stock <= 0 ? ' refund' : ''}`}>{v.stock} in stock</span>
                {!v.active && <span className="pill">Off sale</span>}
              </div>
              {manager && (
              <details>
                  <summary>{owner ? 'Edit, delivery or count' : 'Delivery'}</summary>
                  <div className="var-forms">
                    <form action={changeStock} className="actions">
                      <input type="hidden" name="product_id" value={p.id} />
                      <input type="hidden" name="variant_id" value={v.id} />
                      {owner ? (
                        <select name="mode" aria-label="Kind" defaultValue="receive">
                          <option value="receive">Received</option>
                          <option value="count">Counted on the shelf</option>
                        </select>
                      ) : <input type="hidden" name="mode" value="receive" />}
                      <input name="qty" inputMode="numeric" placeholder={owner ? 'How many' : 'How many came in'} aria-label="Quantity" required style={{ width: 130 }} />
                      <input name="note" placeholder="Note (supplier, invoice)" aria-label="Note" />
                      <button className="btn small" type="submit">Save stock</button>
                    </form>
                    {owner && (
                      <form action={saveVariant} className="form cols">
                        <input type="hidden" name="product_id" value={p.id} />
                        <input type="hidden" name="id" value={v.id} />
                        <div className="field"><label>Size</label><input name="size" defaultValue={v.size} /></div>
                        <div className="field"><label>Colour</label><input name="colour" defaultValue={v.colour} /></div>
                        <div className="field"><label>SKU</label><input name="sku" defaultValue={v.sku} required /></div>
                        <div className="field"><label>Barcode</label><input name="barcode" defaultValue={v.barcode || ''} placeholder="Scan it here" /></div>
                        <div className="field"><label>Own price (Rs)</label><input name="price" inputMode="numeric" defaultValue={v.price ?? ''} placeholder={`${p.price}, the product price`} /></div>
                        <div className="field" style={{ alignSelf: 'end' }}>
                          <label className="check"><input type="checkbox" name="active" defaultChecked={v.active} /> On sale</label>
                          <button className="btn small" type="submit" style={{ marginTop: 8 }}>Save variant</button>
                        </div>
                      </form>
                    )}
                  </div>
                </details>
              )}
            </div>
          ))}
        </div>
        {owner && (
          <details className="var-add">
            <summary>Add a variant</summary>
            <form action={saveVariant} className="form cols">
              <input type="hidden" name="product_id" value={p.id} />
              <div className="field"><label>Size</label><input name="size" /></div>
              <div className="field"><label>Colour</label><input name="colour" /></div>
              <div className="field"><label>SKU</label><input name="sku" placeholder="Made for you" /></div>
              <div className="field"><label>Barcode</label><input name="barcode" placeholder="Optional" /></div>
              <div className="field"><label>Own price (Rs)</label><input name="price" inputMode="numeric" placeholder="Product price" /></div>
              <div className="field"><label>Opening stock</label><input name="stock" inputMode="numeric" placeholder="0" /></div>
              <div className="actions"><button className="btn small" type="submit">Add variant</button></div>
            </form>
          </details>
        )}
      </div>

      <div className="card">
        <h2>Stock changes</h2>
        {moves.length === 0 ? <p className="small muted">No stock changes yet.</p> : (
          <div className="table-scroll">
            <table className="t">
              <thead><tr><th>When</th><th>Variant</th><th>What</th><th className="right">Change</th><th className="hide-sm">Note</th><th className="hide-sm">By</th></tr></thead>
              <tbody>
                {moves.map((m) => (
                  <tr key={m.id}>
                    <td className="small">{dateTime(m.created_at)}</td>
                    <td className="num">{m.sku}</td>
                    <td>{MOVE[m.kind]}{m.grn_id && <> · {owner ? <Link href={`/admin/grn/${m.grn_id}`}>{grnNo(m.grn_id)}</Link> : grnNo(m.grn_id)}</>}{m.sale_id && <> · {owner ? <Link href={`/admin/sales/${m.sale_id}`}>{receiptNo({ id: m.sale_id, kind: m.sale_kind })}</Link> : receiptNo({ id: m.sale_id, kind: m.sale_kind })}</>}</td>
                    <td className="right num">{m.qty > 0 ? `+${m.qty}` : <span className="refund">{m.qty}</span>}</td>
                    <td className="hide-sm small">{m.sale_id || m.grn_id ? '' : m.note}</td>
                    <td className="hide-sm small">{m.by_name || ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {owner && (
        <form action={deleteProduct} className="card">
          <input type="hidden" name="id" value={p.id} />
          <h2>Delete product</h2>
          <p className="small muted" style={{ marginTop: -6 }}>Only for a product that was never sold, for example one added by mistake. A product on past bills can be taken off sale instead.</p>
          <button className="btn danger small" type="submit">Delete {p.name}</button>
        </form>
      )}
    </>
  );
}
