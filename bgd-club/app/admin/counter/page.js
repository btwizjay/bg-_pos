import Link from 'next/link';
import { redirect } from 'next/navigation';
import { q } from '@/lib/db';
import { requireUser } from '@/lib/auth';
import { memberNo, displayPhone, dateTime, rs, waLink, pts } from '@/lib/format';
import { memberFilters } from '@/lib/members';
import { getSettings } from '@/lib/settings';
import { addPurchase } from '../members/actions';
import UsePoints from '../members/UsePoints';
import Flash from '../Flash';
import Pager from '../Pager';
import PrintTicketButton from '../../register/PrintTicketButton';
import LaunchArcText from '../../LaunchArcText';

export const metadata = { title: 'Counter | Branded Gallery Dept. Console' };

const LIST_PAGE = 25;

// The quick screen for the till: find a returning member by mobile or member number and record the bill.
export default async function Counter({ searchParams }) {
  await requireUser();
  const sp = await searchParams;
  const id = Number(sp.id) || null;
  const search = String(sp.q || '').trim();

  let matches = [];
  if (search && !id) {
    const { where, params } = memberFilters({ q: search });
    ({ rows: matches } = await q(
      `SELECT m.id, m.full_name, m.phone, t.name AS tier FROM members m LEFT JOIN tiers t ON t.id = m.tier_id ${where} ORDER BY m.full_name LIMIT 10`,
      params
    ));
    if (matches.length === 1) redirect(`/admin/counter?id=${matches[0].id}`);
  }

  // With nothing searched, the screen lists every member, newest first, a page at a time.
  const page = Math.max(1, Number(sp.page) || 1);
  let list = null;
  if (!search && !id) {
    const [{ rows: count }, { rows }] = await Promise.all([
      q('SELECT count(*)::int AS n FROM members'),
      q(`SELECT m.id, m.full_name, m.phone, m.founding, m.total_spend, m.created_at, t.name AS tier
         FROM members m LEFT JOIN tiers t ON t.id = m.tier_id
         ORDER BY m.created_at DESC, m.id DESC LIMIT ${LIST_PAGE} OFFSET ${(page - 1) * LIST_PAGE}`),
    ]);
    list = { rows, total: count[0].n, pages: Math.max(1, Math.ceil(count[0].n / LIST_PAGE)) };
  }

  let m = null;
  let recent = [];
  let next = null;
  const s = id ? await getSettings() : {};
  if (id) {
    const [{ rows }, { rows: purchases }, { rows: tiers }] = await Promise.all([
      q('SELECT m.*, t.name AS tier, t.benefits FROM members m LEFT JOIN tiers t ON t.id = m.tier_id WHERE m.id=$1', [id]),
      q('SELECT amount, note, created_at FROM purchases WHERE member_id=$1 ORDER BY created_at DESC LIMIT 3', [id]),
      q('SELECT name, min_spend FROM tiers ORDER BY min_spend'),
    ]);
    m = rows[0];
    recent = purchases;
    if (m) next = tiers.find((t) => t.min_spend > m.total_spend);
  }

  return (
    <>
      <div className="page-head"><div><h1>Counter</h1><p>Find a member by mobile number or member number, then record the bill.</p></div></div>
      <Flash ok={sp.ok} err={sp.err} />

      <form className="filters counter-search" method="get">
        <input type="search" name="q" defaultValue={m ? '' : search} placeholder="Mobile or member number, e.g. 077 123 4567 or BGD-0012" inputMode="search" autoFocus={!m} aria-label="Find a member" />
        <button className="btn" type="submit">Find</button>
      </form>

      {list && (
        <div className="card counter-list">
          <div className="actions" style={{ justifyContent: 'space-between', marginBottom: 12 }}>
            <h2 style={{ margin: 0 }}>Registered members</h2>
            <span className="small muted">{list.total} {list.total === 1 ? 'member' : 'members'}, newest first</span>
          </div>
          {list.rows.length === 0 ? (
            <p className="small muted">No members yet. <Link href="/register">Register the first one.</Link></p>
          ) : (
            <div className="table-scroll">
              <table className="t">
                <thead>
                  <tr><th>Member</th><th>Name</th><th>Mobile</th><th>Tier</th><th className="right hide-sm">Spend</th><th className="hide-sm">Joined</th><th /></tr>
                </thead>
                <tbody>
                  {list.rows.map((r) => (
                    <tr key={r.id}>
                      <td className="num"><Link href={`/admin/counter?id=${r.id}`}>{memberNo(r.id)}</Link></td>
                      <td>{r.full_name}{r.founding && <span className="pill red" style={{ marginLeft: 8 }}>Founding</span>}</td>
                      <td className="num">{displayPhone(r.phone)}</td>
                      <td>{r.tier || <span className="muted">None</span>}</td>
                      <td className="right num hide-sm">{rs(r.total_spend)}</td>
                      <td className="small hide-sm">{dateTime(r.created_at)}</td>
                      <td className="right"><Link className="btn ghost small" href={`/admin/counter?id=${r.id}`}>Open</Link></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <Pager page={page} pages={list.pages} href={(p) => `/admin/counter${p > 1 ? `?page=${p}` : ''}`} />
        </div>
      )}

      {search && !id && matches.length === 0 && (
        <div className="card">
          <h2>No member found for &ldquo;{search}&rdquo;</h2>
          <p className="small muted">Check the number with the customer. If they are not a member yet, register them now.</p>
          <div className="actions"><Link className="btn" href={`/register?phone=${encodeURIComponent(search)}`}>Register this customer</Link></div>
        </div>
      )}

      {matches.length > 1 && (
        <div className="card">
          <h2>{matches.length === 10 ? 'More than 10 matches, showing the first 10' : `${matches.length} matches`}</h2>
          <table className="t">
            <tbody>
              {matches.map((r) => (
                <tr key={r.id}>
                  <td><Link href={`/admin/counter?id=${r.id}`}>{r.full_name}</Link><div className="small muted">{memberNo(r.id)}</div></td>
                  <td className="num">{displayPhone(r.phone)}</td>
                  <td>{r.tier || <span className="muted">None</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {id && !m && <div className="flash err">That member could not be found. They may have been deleted.</div>}

      {m && (
        <div className="grid2">
          <div className="card">
            <div className="actions" style={{ justifyContent: 'space-between', marginBottom: 10 }}>
              <div>
                <h2 style={{ margin: 0 }}>{m.full_name}</h2>
                <div className="small muted">{memberNo(m.id)} · {displayPhone(m.phone)}</div>
              </div>
              <div className="actions">
                {m.founding && <span className="pill red">Founding</span>}
                <span className="pill dark">{m.tier || 'No tier'}</span>
              </div>
            </div>
            <dl className="dl">
              <dt>Points</dt><dd className="num"><b>{pts(m.points_balance)}</b> (worth Rs {pts(Math.max(m.points_balance, 0))})</dd>
              <dt>Total spend</dt><dd className="num">{rs(m.total_spend)}</dd>
              <dt>Next tier</dt><dd>{next ? `${next.name}, ${rs(next.min_spend - m.total_spend)} to go` : 'Top tier reached'}</dd>
              <dt>SMS updates</dt><dd>{m.marketing_opt_in ? 'Opted in' : 'Not opted in'}</dd>
            </dl>
            {m.benefits && <><h2 style={{ marginTop: 16 }}>{m.tier} benefits</h2><pre className="benefits"><LaunchArcText text={m.benefits} /></pre></>}
            {m.notes && <><h2 style={{ marginTop: 16 }}>Notes</h2><p className="small" style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{m.notes}</p></>}
            <div className="actions" style={{ marginTop: 16 }}>
              <Link className="btn ghost small" href={`/admin/members/${m.id}`}>Full member page</Link>
              <PrintTicketButton memberId={m.id} className="btn ghost small" />
              {waLink(m.phone) && <a className="btn ghost small" href={waLink(m.phone)} target="_blank" rel="noreferrer">WhatsApp</a>}
            </div>
          </div>

          <div className="card">
            <h2>Use points</h2>
            <p className="small muted" style={{ marginTop: -6 }}>For bills recorded by hand: use points, take the discount off the bill, then record below what the member paid. Bills rung up at the Point of sale record themselves.</p>
            <UsePoints memberId={m.id} balance={m.points_balance} min={Number(s.points_min_redeem) || 0} />
            <h2 style={{ marginTop: 20 }}>Record the bill</h2>
            <form action={addPurchase} className="form">
              <input type="hidden" name="id" value={m.id} />
              <input type="hidden" name="from" value="counter" />
              <div className="segmented" role="radiogroup" aria-label="Type">
                <label><input type="radio" name="kind" value="purchase" defaultChecked /> <span>Purchase</span></label>
                <label><input type="radio" name="kind" value="refund" /> <span>Refund</span></label>
              </div>
              <div className="field"><label htmlFor="amount">Amount (Rs)</label><input id="amount" name="amount" inputMode="numeric" required placeholder="25000" autoFocus /></div>
              <div className="field"><label htmlFor="note">Bill number or note</label><input id="note" name="note" placeholder="Optional" /></div>
              <div className="actions">
                <button className="btn" type="submit">Record</button>
                <Link className="btn ghost" href="/admin/counter">Next customer</Link>
              </div>
            </form>
            <h2 style={{ marginTop: 20 }}>Latest</h2>
            {recent.length === 0 ? <p className="small muted">Nothing recorded yet.</p> : (
              <table className="t">
                <tbody>
                  {recent.map((p, i) => (
                    <tr key={i}>
                      <td className="small">{dateTime(p.created_at)}</td>
                      <td className="right num">{p.amount < 0 ? <span className="refund">Refund {rs(-p.amount)}</span> : rs(p.amount)}</td>
                      <td className="hide-sm small muted">{p.note}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}
    </>
  );
}
