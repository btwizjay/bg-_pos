import Link from 'next/link';
import { requireUser } from '@/lib/auth';
import { importCsv } from '../actions';
import Flash from '../../Flash';

export const metadata = { title: 'Import products | Branded Gallery Dept. Console' };

// Owner: products from a CSV file, for example an export from the old till or a spreadsheet saved as CSV.
export default async function ImportProducts({ searchParams }) {
  await requireUser('OWNER');
  const sp = await searchParams;
  return (
    <>
      <div className="page-head"><div><h1>Import products</h1><p>Bring the catalogue in from a spreadsheet saved as CSV, one row per size and colour.</p></div><Link className="btn ghost" href="/admin/products">Back to products</Link></div>
      <Flash ok={sp.ok} err={sp.err} />
      <div className="grid2">
        <form action={importCsv} className="card form">
          <h2 style={{ margin: 0 }}>Choose the file</h2>
          <div className="field"><input type="file" name="file" accept=".csv,text/csv" required /></div>
          <div className="actions">
            <button className="btn" type="submit">Import</button>
            <a className="btn ghost" href="/admin/products/template">Download a template</a>
          </div>
        </form>
        <div className="card">
          <h2>How the file is read</h2>
          <ul className="rules">
            <li>The first row names the columns: <b>name</b> and <b>price</b>, and any of brand, category, size, colour, sku, barcode, cost, stock.</li>
            <li>Rows with the same name and brand become one product, with a variant for each row.</li>
            <li>A row whose SKU is already in the console updates that variant (without a SKU, the same product, size and colour), so the same file can be imported again.</li>
            <li>Stock sets the count on the shelf. Leave it empty to keep the count the console has.</li>
            <li>Rows without a SKU get one, like P0012-M-BLA. Prices are in rupees, VAT included.</li>
          </ul>
        </div>
      </div>
    </>
  );
}
