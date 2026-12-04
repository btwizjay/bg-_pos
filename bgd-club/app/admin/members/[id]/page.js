import Link from 'next/link';
import { notFound } from 'next/navigation';
import { q } from '@/lib/db';
import { requireUser } from '@/lib/auth';
import { memberNo, displayPhone, dateOnly, dateTime, rs, waLink, pts } from '@/lib/format';
import { canEditPurchase } from '@/lib/members';
import { updateMember, setMembership, addPurchase, updatePurchase, deletePurchase, deleteMember } from '../actions';
import { smsReady, smsNumber } from '@/lib/sms';
import { getSettings } from '@/lib/settings';
import MemberFields from '../MemberFields';
import SmsForm from '../SmsForm';
import UsePoints from '../UsePoints';
import { adjustMemberPoints } from '../points-actions';
import Flash from '../../Flash';
import Pager from '../../Pager';
import PrintTicketButton from '../../../register/PrintTicketButton';
import LaunchArcText from '../../../LaunchArcText';

const PAGE = 20;
const SMS_SHOWN = 10;
const SMS_STATUS = { SENT: 'Sent', FAILED: 'Failed', PENDING: 'Not confirmed', QUEUED: 'Waiting to send' };
const SMS_KIND = { BIRTHDAY: 'Birthday, automatic', WELCOME: 'Welcome, automatic', POINTS: 'Points, automatic', CODE: 'Points code', BROADCAST: 'Broadcast' };
const POINTS_SHOWN = 20;
const POINTS_KIND = { EARN: 'Purchase', REFUND: 'Refund', REDEEM: 'Used at the counter', ADJUST: 'Adjusted by the owner', EXPIRE: 'Expired' };

export default async function MemberPage({ params, searchParams }) {
  const user = await requireUser();
  const { id: rawId } = await params;
  const sp = await searchParams;
  const id = Number(rawId);
  if (!Number.isInteger(id)) notFound();
  const pp = Math.max(1, Number(sp.pp) || 1);
  const editId = Number(sp.edit) || null;

  const [{ rows }, { rows: purchases }, { rows: tiers }, { rows: editRows }, { rows: sms }, { rows: points }, s] = await Promise.all([
    q('SELECT m.*, t.name AS tier, t.benefits FROM members m LEFT JOIN tiers t ON t.id = m.tier_id WHERE m.id=$1', [id]),
    q(`SELECT p.*, u.name AS by_name, count(*) OVER ()::int AS n FROM purchases p LEFT JOIN users u ON u.id = p.created_by
       WHERE p.member_id=$1 ORDER BY p.created_at DESC LIMIT ${PAGE} OFFSET ${(pp - 1) * PAGE}`, [id]),
    q('SELECT id, name, min_spend, points_per_100 FROM tiers ORDER BY min_spend'),
    editId ? q('SELECT * FROM purchases WHERE id=$1 AND member_id=$2', [editId, id]) : { rows: [] },
    q(`SELECT g.id, g.kind, g.body, g.status, g.error, g.created_at, u.name AS by_name FROM messages g LEFT JOIN users u ON u.id = g.sent_by
       WHERE g.member_id=$1 ORDER BY g.created_at DESC LIMIT ${SMS_SHOWN}`, [id]),
    q(`SELECT l.id, l.kind, l.points, l.note, l.created_at, p.amount, u.name AS by_name FROM points_ledger l
       LEFT JOIN purchases p ON p.id = l.purchase_id LEFT JOIN users u ON u.id = l.created_by
       WHERE l.member_id=$1 ORDER BY l.created_at DESC, l.id DESC LIMIT ${POINTS_SHOWN}`, [id]),
    getSettings(),
  ]);
  const m = rows[0];
  if (!m) notFound();
  const owner = user.role === 'OWNER';
  const next = tiers.find((t) => t.min_spend > m.total_spend);
  const purchasePages = Math.max(1, Math.ceil((purchases[0]?.n || 0) / PAGE));
  const editing = editRows[0] && canEditPurchase(user, editRows[0]) ? editRows[0] : null;

  return (
    <>
      <div className="page-head">
        <div>
          <p className="small muted" style={{ margin: 0 }}><Link href="/admin/members">Members</Link> / {memberNo(m.id)}</p>
          <h1>{m.full_name}</h1>
          <p>{memberNo(m.id)} · {displayPhone(m.phone)} · joined {dateOnly(m.created_at)} via {m.source === 'QR' ? 'QR code' : 'the counter'}</p>
        </div>
        <div className="actions">
          <PrintTicketButton memberId={m.id} className="btn ghost small" />
          {waLink(m.phone) && <a className="btn ghost small" href={waLink(m.phone)} target="_blank" rel="noreferrer">WhatsApp</a>}
          {m.founding && <span className="pill red">Founding member</span>}
          <span className="pill dark">{m.tier || 'No tier'}</span>
        </div>
      </div>
      <Flash ok={sp.ok} err={sp.err} />

      <div className="grid2">
        <div className="card">
          <h2>Membership</h2>
          <dl className="dl">
            <dt>Tier</dt><dd>{m.tier || 'None'}{m.tier_locked ? ' (fixed by owner)' : ' (automatic)'}</dd>
            <dt>Total spend</dt><dd className="num">{rs(m.total_spend)}</dd>
            <dt>Points</dt><dd className="num">{pts(m.points_balance)}</dd>
            <dt>Next tier</dt><dd>{next ? `${next.name}, ${rs(next.min_spend - m.total_spend)} to go` : 'Top tier reached'}</dd>
            <dt>SMS updates</dt><dd>{m.marketing_opt_in ? 'Opted in' : 'Not opted in'}</dd>
            <dt>Consent given</dt><dd>{dateTime(m.consent_at)}</dd>
          </dl>
          {m.benefits && <><h2 style={{ marginTop: 18 }}>{m.tier} benefits</h2><pre className="benefits"><LaunchArcText text={m.benefits} /></pre></>}
          {owner && (
            <form action={setMembership} className="form" style={{ marginTop: 18, borderTop: '1px solid var(--limestone)', paddingTop: 16 }}>
              <input type="hidden" name="id" value={m.id} />
              <div className="field">
                <label htmlFor="tier">Tier</label>
                <select id="tier" name="tier" defaultValue={m.tier_locked && m.tier_id ? String(m.tier_id) : 'auto'}>
                  <option value="auto">Automatic, from spend</option>
                  {tiers.map((t) => <option key={t.id} value={t.id}>Fix at {t.name}</option>)}
                </select>
              </div>
              <label className="check"><input type="checkbox" name="founding" defaultChecked={m.founding} /> Founding member</label>
              <div className="actions"><button className="btn ghost" type="submit">Update membership</button></div>
            </form>
          )}
        </div>

        <div className="card">
          {editing ? (
            <>
              <h2>Correct {editing.amount < 0 ? 'a refund' : 'a purchase'} from {dateTime(editing.created_at)}</h2>
              <form action={updatePurchase} className="form">
                <input type="hidden" name="id" value={m.id} />
                <input type="hidden" name="pid" value={editing.id} />
                <div className="field"><label htmlFor="amount">{editing.amount < 0 ? 'Refund amount (Rs)' : 'Bill amount (Rs)'}</label><input id="amount" name="amount" inputMode="numeric" required defaultValue={Math.abs(editing.amount)} autoFocus /></div>
                <div className="field"><label htmlFor="note">Bill number or note</label><input id="note" name="note" defaultValue={editing.note} /></div>
                <div className="actions">
                  <button className="btn" type="submit">Save correction</button>
                  <Link className="btn ghost" href={`/admin/members/${m.id}`}>Cancel</Link>
                </div>
              </form>
            </>
          ) : (
            <>
              <h2>Record a purchase or refund</h2>
              <form action={addPurchase} className="form">
                <input type="hidden" name="id" value={m.id} />
                <div className="segmented" role="radiogroup" aria-label="Type">
                  <label><input type="radio" name="kind" value="purchase" defaultChecked /> <span>Purchase</span></label>
                  <label><input type="radio" name="kind" value="refund" /> <span>Refund</span></label>
                </div>
                <div className="field"><label htmlFor="amount">Amount (Rs)</label><input id="amount" name="amount" inputMode="numeric" required placeholder="25000" /></div>
                <div className="field"><label htmlFor="note">Bill number or note</label><input id="note" name="note" placeholder="Optional" /></div>
                <div className="actions"><button className="btn" type="submit">Record</button></div>
              </form>
            </>
          )}
          <h2 style={{ marginTop: 20 }}>Purchases and refunds</h2>
          {purchases.length === 0 ? <p className="small muted">{pp > 1 ? 'No more entries.' : 'No purchases recorded yet.'}</p> : (
            <table className="t">
              <thead><tr><th>Date</th><th className="right">Amount</th><th className="hide-sm">Note</th><th /></tr></thead>
              <tbody>
                {purchases.map((p) => (
                  <tr key={p.id}>
                    <td className="small">{dateTime(p.created_at)}<div className="muted">{p.by_name || ''}</div></td>
                    <td className="right num">{p.amount < 0 ? <span className="refund">Refund {rs(-p.amount)}</span> : rs(p.amount)}</td>
                    <td className="hide-sm small">{p.note}</td>
                    <td className="right">
                      <div className="actions" style={{ justifyContent: 'flex-end', gap: 6 }}>
                        {canEditPurchase(user, p) && <Link className="btn ghost small" href={`/admin/members/${m.id}?edit=${p.id}`}>Correct</Link>}
                        {owner && (
                          <form action={deletePurchase}><input type="hidden" name="id" value={m.id} /><input type="hidden" name="pid" value={p.id} /><button className="btn danger small" type="submit">Remove</button></form>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <Pager page={pp} pages={purchasePages} href={(p) => `/admin/members/${m.id}${p > 1 ? `?pp=${p}` : ''}`} />
        </div>
      </div>

      <div className="card">
        <div className="actions" style={{ justifyContent: 'space-between', marginBottom: 12 }}>
          <h2 style={{ margin: 0 }}>Points</h2>
          <span className="small muted">Earns {pts(tiers.find((t) => t.id === m.tier_id)?.points_per_100 || 0)} per Rs 100 at {m.tier || 'no tier'}</span>
        </div>
        <div className="grid2" style={{ marginBottom: 0 }}>
          <div>
            <p style={{ margin: '0 0 4px', fontSize: 28, fontWeight: 600 }} className="num">{pts(m.points_balance)} points</p>
            <p className="small muted" style={{ marginTop: 0 }}>Worth Rs {pts(Math.max(m.points_balance, 0))} at the counter.</p>
            <h2 style={{ marginTop: 16 }}>Use points</h2>
            <UsePoints memberId={m.id} balance={m.points_balance} min={Number(s.points_min_redeem) || 0} />
          </div>
          {owner && (
            <form action={adjustMemberPoints} className="form">
              <h2 style={{ margin: 0 }}>Adjust points</h2>
              <input type="hidden" name="id" value={m.id} />
              <div className="segmented" role="radiogroup" aria-label="Add or take away">
                <label><input type="radio" name="direction" value="add" defaultChecked /> <span>Add</span></label>
                <label><input type="radio" name="direction" value="remove" /> <span>Take away</span></label>
              </div>
              <div className="field"><label htmlFor="adj-points">Points</label><input id="adj-points" name="points" inputMode="numeric" required placeholder="500" /></div>
              <div className="field"><label htmlFor="adj-note">Reason</label><input id="adj-note" name="note" required placeholder="e.g. Apology for a late alteration" /></div>
              <div className="actions"><button className="btn ghost" type="submit">Save adjustment</button></div>
            </form>
          )}
        </div>
        {points.length > 0 && (
          <>
            <h2 style={{ marginTop: 20 }}>Points history</h2>
            <table className="t">
              <thead><tr><th>Date</th><th>What</th><th className="right">Points</th></tr></thead>
              <tbody>
                {points.map((l) => (
                  <tr key={l.id}>
                    <td className="small">{dateTime(l.created_at)}<div className="muted">{l.by_name || ''}</div></td>
                    <td className="small">{POINTS_KIND[l.kind]}{l.amount ? `, ${rs(Math.abs(l.amount))}` : ''}{l.note && l.kind !== 'REDEEM' ? ` (${l.note})` : ''}</td>
                    <td className={`right num ${l.points < 0 ? 'points-minus' : 'points-plus'}`}>{l.points > 0 ? '+' : ''}{pts(l.points)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {points.length === POINTS_SHOWN && <p className="small muted">The latest {POINTS_SHOWN}. Every change to points is also in Activity.</p>}
          </>
        )}
      </div>

      <div className="card">
        <h2>Send an SMS</h2>
        {!smsReady() ? <p className="small muted">Text.lk is not connected yet, so SMS cannot be sent.</p>
          : !smsNumber(m.phone) ? <p className="small muted">SMS can only go to Sri Lankan mobile numbers. Use WhatsApp for this member.</p>
          : <SmsForm memberId={m.id} phone={displayPhone(m.phone)} sender={process.env.TEXTLK_SENDER_ID} />}
        {sms.length > 0 && (
          <>
            <h2 style={{ marginTop: 20 }}>SMS sent to this member</h2>
            <table className="t">
              <thead><tr><th>Date</th><th>Message</th><th className="right">Status</th></tr></thead>
              <tbody>
                {sms.map((g) => (
                  <tr key={g.id}>
                    <td className="small">{dateTime(g.created_at)}<div className="muted">{SMS_KIND[g.kind] || g.by_name || ''}</div></td>
                    <td className="small">{g.body}</td>
                    <td className="right small"><span title={g.error || undefined}>{SMS_STATUS[g.status]}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
            {sms.length === SMS_SHOWN && <p className="small muted">The latest {SMS_SHOWN}. Every SMS is also in Activity.</p>}
          </>
        )}
      </div>

      <form action={updateMember} className="card">
        <h2>Details</h2>
        <input type="hidden" name="id" value={m.id} />
        <MemberFields m={m} />
        <div className="actions" style={{ marginTop: 16 }}><button className="btn" type="submit">Save details</button></div>
      </form>

      {owner && (
        <form action={deleteMember} className="card">
          <h2>Delete member</h2>
          <p className="small muted">Deletes this member and their purchase history permanently, for example when a customer asks for their data to be removed. Type <b>{memberNo(m.id)}</b> to confirm.</p>
          <input type="hidden" name="id" value={m.id} />
          <div className="actions">
            <div className="field" style={{ maxWidth: 220 }}><input name="confirm" placeholder={memberNo(m.id)} aria-label="Confirm member number" /></div>
            <button className="btn danger" type="submit">Delete permanently</button>
          </div>
        </form>
      )}
    </>
  );
}
