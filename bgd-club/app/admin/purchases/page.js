import Link from 'next/link';
import { q } from '@/lib/db';
import { requireUser } from '@/lib/auth';
import { getSettings } from '@/lib/settings';
import { memberNo, dateTime, rs, TZ } from '@/lib/format';
import Pager from '../Pager';

const PAGE = 50;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

// Owner review of every purchase and refund recorded at the counter.
export default async function Purchases({ searchParams }) {
  await requireUser('OWNER');
  const sp = await searchParams;
  const s = await getSettings();
  const large = Number(s.large_purchase_rs) || 0;
  const f = {
    from: DATE.test(sp.from || '') ? sp.from : '',
    to: DATE.test(sp.to || '') ? sp.to : '',
    by: String(sp.by || ''),
    kind: ['purchase', 'refund', 'large'].includes(sp.kind) ? sp.kind : '',
  };
  const page = Math.max(1, Number(sp.page) || 1);

  const where = [];
  const params = [];
  const day = `(p.created_at AT TIME ZONE '${TZ}')::date`;
  if (f.from) { params.push(f.from); where.push(`${day} >= $${params.length}`); }
  if (f.to) { params.push(f.to); where.push(`${day} <= $${params.length}`); }
  if (f.by) { params.push(Number(f.by) || 0); where.push(`p.created_by = $${params.length}`); }
  if (f.kind === 'purchase') where.push('p.amount > 0');
  if (f.kind === 'refund') where.push('p.amount < 0');
  if (f.kind === 'large') { params.push(large); where.push(`abs(p.amount) >= $${params.length}`); }
  const w = where.length ? `WHERE ${where.join(' AND ')}` : '';

  const [{ rows: sum }, { rows }, { rows: users }] = await Promise.all([
    q(`SELECT count(*)::int AS n,
         coalesce(sum(amount) FILTER (WHERE amount > 0), 0)::bigint AS sales,
         coalesce(-sum(amount) FILTER (WHERE amount < 0), 0)::bigint AS refunds
       FROM purchases p ${w}`, params),
    q(`SELECT p.*, m.full_name, u.name AS by_name FROM purchases p
       LEFT JOIN members m ON m.id = p.member_id LEFT JOIN users u ON u.id = p.created_by
       ${w} ORDER BY p.created_at DESC LIMIT ${PAGE} OFFSET ${(page - 1) * PAGE}`, params),
    q('SELECT id, name FROM users ORDER BY name'),
  ]);
  const S = sum[0];
  const pages = Math.max(1, Math.ceil(S.n / PAGE));
  const active = Boolean(f.from || f.to || f.by || f.kind);
  const qs = (p) => {
    const u = new URLSearchParams(Object.entries(f).filter(([, v]) => v));
    if (p > 1) u.set('page', String(p));
    const str = u.toString();
    return `/admin/purchases${str ? `?${str}` : ''}`;
  };

  return (
    <>
      <div className="page-head"><div><h1>Purchases</h1><p>Every purchase and refund recorded by the team. Entries of {rs(large)} or more are marked for review (change this in Settings).</p></div></div>
      <form className="filters" method="get">
        <input type="date" name="from" defaultValue={f.from} aria-label="From" />
        <input type="date" name="to" defaultValue={f.to} aria-label="To" />
        <select name="by" defaultValue={f.by} aria-label="Recorded by">
          <option value="">Anyone on the team</option>
          {users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
        </select>
        <select name="kind" defaultValue={f.kind} aria-label="Type">
          <option value="">Purchases and refunds</option>
          <option value="purchase">Purchases only</option>
          <option value="refund">Refunds only</option>
          <option value="large">Large entries only</option>
        </select>
        <button className="btn" type="submit">Filter</button>
        {active && <Link className="btn ghost" href="/admin/purchases">Clear</Link>}
      </form>
      <div className="kpis">
        <div className="kpi"><div className="l">Entries</div><div className="v num">{S.n}</div></div>
        <div className="kpi"><div className="l">Purchases</div><div className="v num" style={{ fontSize: 20, paddingTop: 8 }}>{rs(S.sales)}</div></div>
        <div className="kpi"><div className="l">Refunds</div><div className="v num" style={{ fontSize: 20, paddingTop: 8 }}>{rs(S.refunds)}</div></div>
        <div className="kpi"><div className="l">Net</div><div className="v num" style={{ fontSize: 20, paddingTop: 8 }}>{rs(S.sales - S.refunds)}</div></div>
      </div>
      <table className="t">
        <thead><tr><th>When</th><th>Member</th><th className="right">Amount</th><th className="hide-sm">Note</th><th className="hide-sm">Recorded by</th></tr></thead>
        <tbody>
          {rows.length === 0 && <tr><td colSpan={5} className="muted">Nothing recorded{active ? ' for these filters' : ' yet'}.</td></tr>}
          {rows.map((p) => (
            <tr key={p.id}>
              <td className="small">{dateTime(p.created_at)}</td>
              <td><Link href={`/admin/members/${p.member_id}`}>{p.full_name}</Link><div className="small muted">{memberNo(p.member_id)}</div></td>
              <td className="right num">
                {p.amount < 0 ? <span className="refund">Refund {rs(-p.amount)}</span> : rs(p.amount)}
                {large > 0 && Math.abs(p.amount) >= large && <div><span className="pill red">Large</span></div>}
              </td>
              <td className="hide-sm small">{p.note}</td>
              <td className="hide-sm small">{p.by_name || <span className="muted">Removed account</span>}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <Pager page={page} pages={pages} href={qs} />
    </>
  );
}
