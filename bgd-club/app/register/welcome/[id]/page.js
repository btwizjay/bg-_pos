import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { q } from '@/lib/db';
import { getUser } from '@/lib/auth';
import { rs, waLink } from '@/lib/format';
import { cardData } from '@/lib/members';
import TagBackground from '../../../join/TagBackground';
import WelcomeCard from '../../WelcomeCard';
import ShowCard from './ShowCard';
import CustomerScreenControls from '../../CustomerScreenControls';
import PrintTicketButton from '../../PrintTicketButton';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Welcome | Branded Gallery Dept.', robots: { index: false, follow: false } };

// The moment after joining: the member card, shown to the customer here and on the customer screen if one
// is connected. The cashier's buttons sit in the bar at the bottom and never reach the customer screen.
export default async function Welcome({ params }) {
  const user = await getUser();
  if (!user) redirect('/admin/login?next=/register');
  const id = Number((await params).id);
  if (!Number.isInteger(id)) notFound();
  const [{ rows }, { rows: tiers }] = await Promise.all([
    q('SELECT m.*, t.name AS tier, t.benefits FROM members m LEFT JOIN tiers t ON t.id = m.tier_id WHERE m.id = $1', [id]),
    q('SELECT id, name, min_spend FROM tiers ORDER BY min_spend ASC, sort_order ASC'),
  ]);
  const m = rows[0];
  if (!m) notFound();

  const card = cardData(m, tiers);
  const message = [
    `Welcome to Branded Gallery Dept. Members, ${card.firstName}.`,
    '',
    `Member number: ${card.memberNo}`,
    card.tier ? `Tier: ${card.tier}${card.founding ? ' (founding member)' : ''}` : null,
    card.next ? `Next: ${card.next.name}, ${rs(card.next.toGo)} in purchases away.` : null,
    '',
    'Give your mobile number at the counter on every visit. There is nothing to carry.',
    '',
    'Worth the drive.',
  ].filter((l) => l !== null).join('\n');
  const wa = waLink(m.phone);

  return (
    <main className="welcome">
      <TagBackground quiet />
      <WelcomeCard card={card} />
      <nav className="welcome-staff" aria-label="For the team">
        <ShowCard card={card} />
        {wa && <a className="welcome-btn" href={`${wa}?text=${encodeURIComponent(message)}`} target="_blank" rel="noreferrer">Send on WhatsApp</a>}
        <PrintTicketButton memberId={m.id} />
        <Link className="welcome-btn" href={`/admin/counter?id=${m.id}`}>Record a purchase</Link>
        <Link className="welcome-btn primary" href="/register">Next customer</Link>
        <CustomerScreenControls variant="bar" />
      </nav>
    </main>
  );
}
