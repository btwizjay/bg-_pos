import { redirect } from 'next/navigation';
import { getUser } from '@/lib/auth';
import { getSettings } from '@/lib/settings';
import { upcomingEvent } from '@/lib/join';
import { eventWhen } from '@/lib/events';
import LaunchArcHero from './LaunchArcHero';
import JoinFlow from './JoinFlow';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Launch Arc | Branded Gallery Dept.' };

// The QR code on every member tag and on the printed Launch Arc invitation cards opens this page.
// Signed-in staff go straight to the counter registration. Everyone else sees Launch Arc and joins on their own
// phone (or, already a member, is told so and can open their invitation).
export default async function JoinPage() {
  if (await getUser()) redirect('/register');
  const [s, event] = await Promise.all([getSettings(), upcomingEvent()]);
  const when = event ? eventWhen(event.starts_at) : null;
  return (
    <LaunchArcHero heading={s.welcome_heading} eventLine={s.event_line} compact>
      <JoinFlow privacyText={s.privacy_text} eventName={event ? event.name : ''} eventWhen={when ? `${when.short} onwards` : ''} />
    </LaunchArcHero>
  );
}
