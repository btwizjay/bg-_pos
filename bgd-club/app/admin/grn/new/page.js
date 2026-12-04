import Link from 'next/link';
import { q } from '@/lib/db';
import { requireUser } from '@/lib/auth';
import { todayLK } from '@/lib/format';
import { createGrn } from '../actions';
import Flash from '../../Flash';
import GrnTabs from '../GrnTabs';

export const metadata = { title: 'New GRN | Branded Gallery Dept. Console' };

// Owner: start a GRN from the supplier invoice's header. The lines come next.
export default async function NewGrn({ searchParams }) {
  await requireUser('OWNER');
  const sp = await searchParams;
  const { rows: suppliers } = await q('SELECT id, name, credit_days FROM suppliers WHERE active ORDER BY name');
  return (
    <>
      <GrnTabs />
      <div className="page-head"><div><h1>New GRN</h1><p>Copy the details from the top of the supplier invoice. You add its lines on the next page.</p></div><Link className="btn ghost" href="/admin/grn">Back</Link></div>
      <Flash ok={sp.ok} err={sp.err} />
      {suppliers.length === 0 ? (
        <div className="card"><p className="small" style={{ margin: 0 }}>Add the supplier first. <Link href="/admin/suppliers">Suppliers</Link></p></div>
      ) : (
        <form action={createGrn} className="card form">
          <div className="form cols">
            <div className="field">
              <label htmlFor="supplier_id">Supplier</label>
              <select id="supplier_id" name="supplier_id" required defaultValue="">
                <option value="" disabled>Choose…</option>
                {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}{s.credit_days ? ` (${s.credit_days} days credit)` : ''}</option>)}
              </select>
              <div className="hint">Not listed? <Link href="/admin/suppliers">Add the supplier</Link>.</div>
            </div>
            <div className="field"><label htmlFor="invoice_no">Supplier invoice number</label><input id="invoice_no" name="invoice_no" required placeholder="CD-970121905" /></div>
          </div>
          <div className="form cols">
            <div className="field"><label htmlFor="invoice_date">Invoice date</label><input id="invoice_date" name="invoice_date" type="date" /></div>
            <div className="field"><label htmlFor="received_date">Goods arrived</label><input id="received_date" name="received_date" type="date" defaultValue={todayLK()} required /></div>
            <div className="field"><label htmlFor="due_date">Payment due</label><input id="due_date" name="due_date" type="date" /><div className="hint">Leave empty to work it out from the invoice date and the supplier&rsquo;s credit days.</div></div>
          </div>
          <div className="field"><label htmlFor="invoice_total">Invoice total, as printed (LKR)</label><input id="invoice_total" name="invoice_total" inputMode="decimal" placeholder="1,676,257.75" /><div className="hint">What the supplier asks you to pay. The GRN checks its lines against it.</div></div>
          <div className="field"><label htmlFor="note">Note</label><input id="note" name="note" placeholder="Optional, for example Box 06" /></div>
          <div className="actions"><button className="btn" type="submit">Start GRN</button></div>
        </form>
      )}
    </>
  );
}
