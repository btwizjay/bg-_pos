import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { q } from '@/lib/db';
import { getUser } from '@/lib/auth';
import { rs, dateOnly, displayPhone, pts } from '@/lib/format';
import { cardData } from '@/lib/members';
import { getSettings } from '@/lib/settings';
import UsePoints from '../../admin/members/UsePoints';
import VisitShell from '../VisitShell';
import RecordBill from './RecordBill';
import ShowCard from '../../register/welcome/[id]/ShowCard';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Record the bill | Branded Gallery Dept.', robots: { index: false, follow: false } };

// Step 2 of a returning member's visit: who they are at a glance, then the bill.
// The customer screen shows "Welcome back" with their card while the cashier records it.
export default async function VisitMember({ params }) {
  const user = await getUser();
  if (!user) redirect('/admin/login?next=/visit');
  const id = Number((await params).id);
  if (!Number.isInteger(id)) notFound();
  const [{ rows }, { rows: tiers }, { rows: recent }, s] = await Promise.all([
    q('SELECT m.*, t.name AS tier, t.benefits FROM members m LEFT JOIN tiers t ON t.id = m.tier_id WHERE m.id = $1', [id]),
    q('SELECT id, name, min_spend FROM tiers ORDER BY min_spend ASC, sort_order ASC'),
    q('SELECT amount, note, created_at FROM purchases WHERE member_id = $1 ORDER BY created_at DESC LIMIT 3', [id]),
    getSettings(),
  ]);
  const m = rows[0];
  if (!m) notFound();
  const card = { ...cardData(m, tiers), visit: {} };
  const min = Number(s.points_min_redeem) || 0;

  return (
    <VisitShell step={2} userName={user.name}>
      <ShowCard card={card} quiet />
      <div className="reg-step">
        <h1>Record the bill.</h1>
        <p className="reg-lede">Every purchase counts toward {card.firstName}&rsquo;s next tier.</p>

        <section className="vs-member" aria-label="The member">
          <div className="vs-who">
            <b>{m.full_name}</b>
            <span>{card.memberNo} · {displayPhone(m.phone)}</span>
          </div>
          <div className="vs-badges">
            {m.founding && <span className="pill red">Founding</span>}
            <span className="pill dark">{m.tier || 'No tier'}</span>
          </div>
          <dl className="vs-stats">
            <div><dt>Spent so far</dt><dd>{rs(card.spend)}</dd></div>
            <div><dt>Next tier</dt><dd>{card.next ? `${card.next.name}, ${rs(card.next.toGo)} to go` : 'Top tier reached'}</dd></div>
            <div><dt>Points</dt><dd>{pts(card.points)} <small className="muted">(Rs {pts(Math.max(card.points, 0))})</small></dd></div>
          </dl>
          {m.notes && <p className="vs-notes"><b>Notes</b> {m.notes}</p>}
          {recent.length > 0 && (
            <p className="vs-recent">
              <b>Last visits</b>{' '}
              {recent.map((p, i) => (
                <span key={i}>{dateOnly(p.created_at)}: {p.amount < 0 ? `refund ${rs(-p.amount)}` : rs(p.amount)}{i < recent.length - 1 ? ' · ' : ''}</span>
              ))}
            </p>
          )}
        </section>

        {card.points >= min && (
          <details className="vs-points">
            <summary>Use points: {pts(card.points)} available, worth Rs {pts(card.points)}</summary>
            <p className="small muted">For bills recorded by hand: send the member a code, take the discount off the bill, then record below what they paid. At the Point of sale, points are used at payment.</p>
            <UsePoints memberId={m.id} balance={card.points} min={min} variant="visit" />
          </details>
        )}

        <RecordBill memberId={m.id} spend={card.spend} />
        <p className="vs-alt">
          <Link href={`/visit/${m.id}/done`}>No purchase, just checking in</Link>
          <Link href={`/admin/members/${m.id}`}>Full member page</Link>
        </p>
      </div>
    </VisitShell>
  );
}
