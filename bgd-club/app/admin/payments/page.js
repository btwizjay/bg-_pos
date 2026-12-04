import { q } from '@/lib/db';
import { requireUser } from '@/lib/auth';
import { rs } from '@/lib/format';
import { saveTerminal } from './actions';
import Flash from '../Flash';
import SettingsTabs from '../SettingsTabs';

export const metadata = { title: 'Card machines | Branded Gallery Dept. Console' };

// Owner: the card machines (one per bank) and providers such as MintPay that the till takes payment on.
export default async function Payments({ searchParams }) {
  await requireUser('OWNER');
  const sp = await searchParams;
  const { rows } = await q(
    `SELECT t.*,
       COALESCE(sum(p.amount) FILTER (WHERE s.kind = 'SALE' AND s.created_at > now() - interval '30 days'), 0)::bigint
         - COALESCE(sum(p.amount) FILTER (WHERE s.kind = 'RETURN' AND s.created_at > now() - interval '30 days'), 0)::bigint AS last30
     FROM pay_terminals t LEFT JOIN sale_payments p ON p.terminal_id = t.id LEFT JOIN sales s ON s.id = p.sale_id AND s.status = 'DONE'
     GROUP BY t.id ORDER BY t.active DESC, t.sort_order, t.name`
  );
  return (
    <>
      <SettingsTabs />
      <div className="page-head"><div><h1>Card machines</h1><p>Each bank card machine, and providers such as MintPay. The cashier picks one for every card payment, so each machine&rsquo;s total can be matched to its bank settlement.</p></div></div>
      <Flash ok={sp.ok} err={sp.err} />
      <div className="table-scroll">
        <table className="t">
          <thead><tr><th>Machine or provider</th><th>Kind</th><th className="right">Order</th><th className="right">Last 30 days</th><th /></tr></thead>
          <tbody>
            {rows.length === 0 && <tr><td colSpan={5} className="muted">None yet. Until you add one, the till takes card payments as plain Card.</td></tr>}
            {rows.map((t) => (
              <tr key={t.id} className={t.active ? '' : 'muted'}>
                <td><b>{t.name}</b>{!t.active && <span className="pill" style={{ marginLeft: 8 }}>Not in use</span>}</td>
                <td className="small">{t.kind === 'CARD' ? 'Card machine' : 'Provider (no card details)'}</td>
                <td className="right num">{t.sort_order}</td>
                <td className="right num">{rs(t.last30)}</td>
                <td className="right">
                  <details className="sup-edit">
                    <summary className="btn ghost small">Edit</summary>
                    <form action={saveTerminal} className="form">
                      <input type="hidden" name="id" value={t.id} />
                      <div className="field"><label>Name</label><input name="name" defaultValue={t.name} required /></div>
                      <div className="field"><label>Kind</label>
                        <select name="kind" defaultValue={t.kind}><option value="CARD">Card machine</option><option value="OTHER">Provider (MintPay, Koko, QR)</option></select>
                      </div>
                      <div className="field"><label>Order on the till</label><input name="sort_order" inputMode="numeric" defaultValue={t.sort_order} /></div>
                      <label className="check"><input type="checkbox" name="active" defaultChecked={t.active} /> In use</label>
                      <button className="btn small" type="submit">Save</button>
                    </form>
                  </details>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <form action={saveTerminal} className="card form" style={{ marginTop: 22 }}>
        <h2 style={{ margin: 0 }}>Add a machine or provider</h2>
        <div className="form cols">
          <div className="field"><label htmlFor="name">Name</label><input id="name" name="name" required placeholder="Sampath Bank" /><div className="hint">As the cashier should see it on the till.</div></div>
          <div className="field"><label htmlFor="kind">Kind</label>
            <select id="kind" name="kind" defaultValue="CARD"><option value="CARD">Card machine</option><option value="OTHER">Provider (MintPay, Koko, QR)</option></select>
            <div className="hint">A card machine asks for the card type, last 4 digits and approval code.</div>
          </div>
          <div className="field"><label htmlFor="sort_order">Order on the till</label><input id="sort_order" name="sort_order" inputMode="numeric" placeholder="0" /></div>
        </div>
        <div className="actions"><button className="btn" type="submit">Add</button></div>
      </form>
      <div className="card" style={{ marginTop: 22 }}>
        <h2 style={{ margin: 0 }}>Cash drawer and receipt printer</h2>
        <p className="small">The drawer is plugged into the receipt printer and opens whenever the printer prints: on every receipt, and on <b>Open drawer</b> at the till (logged on the shift with the reason). A cash sale without a receipt opens it too. Set up the till computer once:</p>
        <ol className="small" style={{ lineHeight: 1.7 }}>
          <li>Make the receipt printer the <b>default printer</b> in Windows.</li>
          <li>In the printer&rsquo;s driver (Printers, the receipt printer, Printing preferences or Printer properties) turn on the cash drawer: on Epson TM printers <i>Cash Drawer: Open before printing</i>; on XPrinter and most others <i>Cash drawer: Open before print</i>.</li>
          <li>Open the till with <code>open-till.cmd</code> (in the project&rsquo;s <code>scripts</code> folder, copy it to the desktop). It starts Edge with silent printing, so receipts and the drawer need no print dialog.</li>
        </ol>
      </div>
    </>
  );
}
