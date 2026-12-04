import { notFound, redirect } from 'next/navigation';
import { getUser } from '@/lib/auth';
import { getEvent } from '@/lib/events';
import { inviteSerif } from '../../font';
import { invitationView } from '../../view';
import Invitation from '../../Invitation';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Invitation preview | Branded Gallery Dept.', robots: { index: false, follow: false } };

// The team's preview of an event's invitation, as a sample member sees it. Nothing here is saved.
export default async function InvitationPreview({ params }) {
  if (!(await getUser())) redirect('/admin/login');
  const e = await getEvent((await params).id);
  if (!e) notFound();
  const sample = {
    token: 'preview', rsvp: null, open_count: 0,
    event_name: e.name, starts_at: e.starts_at, venue: e.venue, tagline: e.tagline, details: e.details, map_url: e.map_url,
    member_id: 42, full_name: 'Amaya Perera', founding: true, points_balance: 1250, marketing_opt_in: true, tier: 'Orbit',
  };
  return <div className={inviteSerif.variable}><Invitation {...(await invitationView(sample, { preview: true }))} /></div>;
}
