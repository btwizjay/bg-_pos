import Link from 'next/link';
import { q } from '@/lib/db';
import { requireUser } from '@/lib/auth';
import { saveProduct } from '../actions';
import Flash from '../../Flash';

export const metadata = { title: 'New product | Branded Gallery Dept. Console' };

// Owner: a new product. Sizes and colours become one variant each, every one with its own SKU and stock.
export default async function NewProduct({ searchParams }) {
  await requireUser('OWNER');
  const sp = await searchParams;
  const { rows: cats } = await q("SELECT DISTINCT category FROM products WHERE category <> '' ORDER BY category");
  return (
    <>
      <div className="page-head"><div><h1>New product</h1><p>One product, with a variant for each size and colour.</p></div><Link className="btn ghost" href="/admin/products">Back to products</Link></div>
      <Flash ok={sp.ok} err={sp.err} />
      <form action={saveProduct} className="card form">
        <div className="form cols">
          <div className="field"><label htmlFor="name">Name</label><input id="name" name="name" required autoFocus placeholder="Oversized Tee" /></div>
          <div className="field"><label htmlFor="brand">Brand</label><input id="brand" name="brand" placeholder="Optional" /></div>
          <div className="field">
            <label htmlFor="category">Category</label>
            <input id="category" name="category" list="cats" placeholder="Tees, Denim, Footwear" />
            <datalist id="cats">{cats.map((c) => <option key={c.category} value={c.category} />)}</datalist>
          </div>
        </div>
        <div className="form cols">
          <div className="field"><label htmlFor="price">Selling price (Rs, VAT included)</label><input id="price" name="price" inputMode="numeric" required placeholder="7,990" /></div>
          <div className="field"><label htmlFor="cost">Cost (Rs)</label><input id="cost" name="cost" inputMode="numeric" placeholder="Optional, for stock value" /></div>
        </div>
        <h2 style={{ marginTop: 8, marginBottom: 0 }}>Variants</h2>
        <div className="form cols">
          <div className="field"><label htmlFor="sizes">Sizes</label><input id="sizes" name="sizes" placeholder="S, M, L, XL" /><div className="hint">Separate with commas. Leave empty for one size.</div></div>
          <div className="field"><label htmlFor="colours">Colours</label><input id="colours" name="colours" placeholder="Black, Bone" /><div className="hint">Every size is made in every colour.</div></div>
          <div className="field"><label htmlFor="stock">Opening stock of each</label><input id="stock" name="stock" inputMode="numeric" placeholder="0" /></div>
        </div>
        <div className="form cols">
          <div className="field"><label htmlFor="sku">SKU</label><input id="sku" name="sku" placeholder="Made for you" /><div className="hint">Only for a product with one variant. Otherwise each gets its own, like P0012-M-BLA.</div></div>
          <div className="field"><label htmlFor="barcode">Barcode</label><input id="barcode" name="barcode" placeholder="Scan the maker's barcode" /><div className="hint">Only for one variant. Add barcodes to each variant after saving, or print our labels.</div></div>
        </div>
        <div className="actions"><button className="btn" type="submit">Add product</button></div>
      </form>
    </>
  );
}
