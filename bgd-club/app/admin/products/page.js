import Link from 'next/link';
import { q } from '@/lib/db';
import { requireUser } from '@/lib/auth';
import { rs } from '@/lib/format';
import Flash from '../Flash';
import Pager from '../Pager';

export const metadata = { title: 'Products | Branded Gallery Dept. Console' };
const PAGE = 40;

// The catalogue the till sells from: search, category and stock filters. Owners add and edit products.
export default async function Products({ searchParams }) {
  const user = await requireUser();
  const sp = await searchParams;
  const f = {
    q: String(sp.q || '').trim().slice(0, 80),
    category: String(sp.category || '').slice(0, 60),
    brand: String(sp.brand || '').slice(0, 60),
    type: ['BRANDED', 'UNBRANDED'].includes(sp.type) ? sp.type : '',
    stock: ['low', 'out', 'off', 'note'].includes(sp.stock) ? sp.stock : '',
  };
  const page = Math.max(1, Number(sp.page) || 1);
  const where = [];
  const params = [];
  if (f.q) {
    params.push(`%${f.q}%`);
    where.push(`(p.name ILIKE $${params.length} OR p.brand ILIKE $${params.length} OR EXISTS (SELECT 1 FROM product_variants x WHERE x.product_id = p.id AND (x.sku ILIKE $${params.length} OR x.barcode ILIKE $${params.length})))`);
  }
  if (f.category) { params.push(f.category); where.push(`p.category = $${params.length}`); }
  if (f.brand) { params.push(f.brand); where.push(`p.brand = $${params.length}`); }
  if (f.type) { params.push(f.type); where.push(`p.kind = $${params.length}`); }
  if (f.stock === 'note') where.push("p.note <> ''");
  if (f.stock === 'off') where.push('NOT p.active');
  else where.push('p.active');
  const having = f.stock === 'out' ? 'HAVING COALESCE(sum(v.stock) FILTER (WHERE v.active), 0) <= 0'
    : f.stock === 'low' ? 'HAVING bool_or(v.active AND v.stock <= 2)' : '';
  const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const base = `FROM products p LEFT JOIN product_variants v ON v.product_id = p.id ${w} GROUP BY p.id ${having}`;

  const [{ rows: count }, { rows }, { rows: cats }, { rows: k }, { rows: brands }] = await Promise.all([
    q(`SELECT count(*)::int AS n FROM (SELECT p.id ${base}) x`, params),
    q(`SELECT p.*, count(v.id) FILTER (WHERE v.active)::int AS variants, COALESCE(sum(v.stock) FILTER (WHERE v.active), 0)::int AS stock,
         min(COALESCE(v.price, p.price)) FILTER (WHERE v.active) AS min_price, max(COALESCE(v.price, p.price)) FILTER (WHERE v.active) AS max_price
       ${base} ORDER BY p.name LIMIT ${PAGE} OFFSET ${(page - 1) * PAGE}`, params),
    q("SELECT DISTINCT category FROM products WHERE category <> '' ORDER BY category"),
    q(`SELECT count(DISTINCT p.id) FILTER (WHERE p.active)::int AS products, COALESCE(sum(v.stock) FILTER (WHERE p.active AND v.active AND v.stock > 0), 0)::int AS units,
         COALESCE(sum(v.stock * p.cost) FILTER (WHERE p.active AND v.active AND v.stock > 0), 0)::bigint AS at_cost,
         count(v.id) FILTER (WHERE p.active AND v.active AND v.stock <= 0)::int AS out
       FROM products p LEFT JOIN product_variants v ON v.product_id = p.id`),
    q("SELECT DISTINCT brand FROM products WHERE brand <> '' ORDER BY brand"),
  ]);
  const pages = Math.max(1, Math.ceil(count[0].n / PAGE));
  const active = Boolean(f.q || f.category || f.stock || f.brand || f.type);
  const labelQs = new URLSearchParams(Object.entries({ q: f.q, brand: f.brand, category: f.category }).filter(([, v]) => v)).toString();
  const qs = (p) => {
    const u = new URLSearchParams(Object.entries(f).filter(([, v]) => v));
    if (p > 1) u.set('page', String(p));
    const s = u.toString();
    return `/admin/products${s ? `?${s}` : ''}`;
  };
  const owner = user.role === 'OWNER';
  const K = k[0];

  return (
    <>
      <div className="page-head">
        <div><h1>Products</h1><p>Everything the till sells. Each size and colour is its own variant, with its own SKU, barcode and stock.</p></div>
        {owner && (
          <div className="actions">
            <Link className="btn" href="/admin/products/new">New product</Link>
            <Link className="btn ghost" href="/admin/products/import">Import from CSV</Link>
          </div>
        )}
      </div>
      <Flash ok={sp.ok} err={sp.err} />
      <div className="kpis">
        <div className="kpi"><div className="l">Products on sale</div><div className="v num">{K.products}</div></div>
        <div className="kpi"><div className="l">Units in stock</div><div className="v num">{K.units.toLocaleString('en-LK')}</div></div>
        {owner && <div className="kpi"><div className="l">Stock at cost</div><div className="v num" style={{ fontSize: 20, paddingTop: 8 }}>{rs(K.at_cost)}</div></div>}
        <div className="kpi"><div className="l">Variants out of stock</div><div className="v num">{K.out}</div></div>
      </div>
      <form className="filters" method="get">
        <input type="search" name="q" defaultValue={f.q} placeholder="Name, brand, SKU or barcode" aria-label="Search products" />
        <select name="category" defaultValue={f.category} aria-label="Category">
          <option value="">All categories</option>
          {cats.map((c) => <option key={c.category} value={c.category}>{c.category}</option>)}
        </select>
        <select name="type" defaultValue={f.type} aria-label="Type">
          <option value="">Branded and unbranded</option>
          <option value="BRANDED">Branded</option>
          <option value="UNBRANDED">Unbranded</option>
        </select>
        <select name="brand" defaultValue={f.brand} aria-label="Brand">
          <option value="">All brands</option>
          {brands.map((b) => <option key={b.brand} value={b.brand}>{b.brand}</option>)}
        </select>
        <select name="stock" defaultValue={f.stock} aria-label="Stock">
          <option value="">On sale</option>
          <option value="low">2 or fewer of a variant</option>
          <option value="out">Out of stock</option>
          <option value="off">Off sale</option>
          <option value="note">With a note</option>
        </select>
        <button className="btn" type="submit">Filter</button>
        {active && <Link className="btn ghost" href="/admin/products">Clear</Link>}
        <a className="btn ghost" href={`/pos/labels/stock${labelQs ? `?${labelQs}` : ''}`} target="_blank" rel="noopener">Print labels{active ? ' for these' : ' for all stock'}</a>
      </form>
      <div className="table-scroll">
        <table className="t">
          <thead><tr><th>Product</th><th>Category</th><th className="right">Price</th><th className="right">Variants</th><th className="right">In stock</th><th /></tr></thead>
          <tbody>
            {rows.length === 0 && (
              <tr><td colSpan={6} className="muted">
                {active ? 'No products match.' : owner ? <>No products yet. <Link href="/admin/products/new">Add the first one</Link> or <Link href="/admin/products/import">import a CSV</Link>.</> : 'No products yet.'}
              </td></tr>
            )}
            {rows.map((p) => (
              <tr key={p.id}>
                <td><Link href={`/admin/products/${p.id}`}>{p.name}</Link>{p.brand && <div className="small muted">{p.brand}</div>}{p.kind === 'UNBRANDED' && <div className="small muted">Unbranded · style {String(p.style_no).padStart(4, '0')}</div>}{p.note && <div className="product-note-flag">Note: {p.note}</div>}</td>
                <td>{p.category || <span className="muted">—</span>}</td>
                <td className="right num">{p.min_price !== null && Number(p.min_price) !== Number(p.max_price) ? `${rs(p.min_price)} – ${rs(p.max_price)}` : rs(p.min_price ?? p.price)}</td>
                <td className="right num">{p.variants}</td>
                <td className="right num">{p.stock <= 0 ? <span className="refund">{p.stock}</span> : p.stock}</td>
                <td className="right"><Link className="btn ghost small" href={`/admin/products/${p.id}`}>Open</Link></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Pager page={page} pages={pages} href={qs} />
    </>
  );
}
