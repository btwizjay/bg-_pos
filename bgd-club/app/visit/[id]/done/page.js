import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { q } from '@/lib/db';
import { getUser } from '@/lib/auth';
import { getSettings } from '@/lib/settings';
import { rs, waLink, pts } from '@/lib/format';
import { cardData } from '@/lib/members';
import { pickTier } from '@/lib/tiers';
import TagBackground from '../../../join/TagBackground';
import WelcomeCard from '../../../register/WelcomeCard';
import ShowCard from '../../../register/welcome/[id]/ShowCard';
import PrintTicketButton from '../../../register/PrintTicketButton';
import CustomerScreenControls from '../../../register/CustomerScreenControls';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Welcome back | Branded Gallery Dept.', robots: { index: false, follow: false } };

// Step 3 of a returning member's visit: the updated card, "Good to see you", a celebration if the bill took
// them up a tier, and the cashier's next moves. `pid` is the entry just recorded; without it, a look-up only.
export default async function VisitDone({ params, searchParams }) {
  const user = await getUser();
  if (!user) redirect('/admin/login?next=/visit');
  const id = Number((await params).id);
  const pid = Number((await searchParams).pid) || null;
  if (!Number.isInteger(id)) notFound();
  const [{ rows }, { rows: tiers }, { rows: entries }, s] = await Promise.all([
    q('SELECT m.*, t.name AS tier, t.benefits FROM members m LEFT JOIN tiers t ON t.id = m.tier_id WHERE m.id = $1', [id]),
    q('SELECT id, name, min_spend FROM tiers ORDER BY min_spend ASC, sort_order ASC'),
    pid ? q(`SELECT p.amount, p.note, l.points FROM purchases p LEFT JOIN points_ledger l ON l.purchase_id = p.id
             WHERE p.id = $1 AND p.member_id = $2`, [pid, id]) : { rows: [] },
    getSettings(),
  ]);
  const m = rows[0];
  if (!m) notFound();
  const entry = entries[0] || null;

  // Did this bill take them up a tier? Compare with the tier their spend before it would have given.
  let tierUp = false;
  if (entry && entry.amount > 0 && !m.tier_locked) {
    const before = pickTier(tiers, Math.max(Number(m.total_spend) - entry.amount, 0), m.founding ? s.founding_tier_id : null);
    const now = tiers.find((t) => t.id === m.tier_id);
    tierUp = Boolean(now && (!before || now.min_spend > before.min_spend));
  }
  const card = {
    ...cardData(m, tiers),
    visit: entry ? { amount: Math.abs(entry.amount), refund: entry.amount < 0, tierUp, earned: entry.points || 0 } : {},
  };

  const message = [
    `Thank you for visiting Branded Gallery Dept., ${card.firstName}.`,
    '',
    entry ? `${entry.amount < 0 ? 'Refund' : 'Added today'}: ${rs(Math.abs(entry.amount))}` : null,
    `Member number: ${card.memberNo}`,
    card.tier ? `Tier: ${card.tier}${tierUp ? ' (new)' : ''}` : null,
    entry && entry.points > 0 ? `Points earned today: ${pts(entry.points)}` : null,
    `Points balance: ${pts(card.points)}`,
    `Spent with us so far: ${rs(card.spend)}`,
    card.next ? `Next: ${card.next.name}, ${rs(card.next.toGo)} in purchases away.` : 'You are at our top tier.',
    '',
    'Worth the drive.',
  ].filter((l) => l !== null).join('\n');
  const wa = waLink(m.phone);

  return (
    <main className="welcome">
      <TagBackground quiet />
      <WelcomeCard card={card} />
      <nav className="welcome-staff" aria-label="For the team">
        {entry && (
          <span className="visit-recorded">
            {entry.amount < 0 ? 'Refund' : 'Recorded'} {rs(Math.abs(entry.amount))}{entry.note ? ` (${entry.note})` : ''}
          </span>
        )}
        <ShowCard card={card} />
        <PrintTicketButton memberId={m.id} />
        {wa && <a className="welcome-btn" href={`${wa}?text=${encodeURIComponent(message)}`} target="_blank" rel="noreferrer">Send on WhatsApp</a>}
        <Link className="welcome-btn" href={`/visit/${m.id}`}>Record another</Link>
        <Link className="welcome-btn primary" href="/visit">Next customer</Link>
        <CustomerScreenControls variant="bar" />
      </nav>
    </main>
  );
}
