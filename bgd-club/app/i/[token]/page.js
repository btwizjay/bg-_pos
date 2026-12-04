import { notFound } from 'next/navigation';
import { headers } from 'next/headers';
import { getUser } from '@/lib/auth';
import { invitationByToken, recordOpen } from '@/lib/events';
import { inviteSerif } from '../font';
import { invitationView } from '../view';
import Invitation from '../Invitation';

export const dynamic = 'force-dynamic';

// Link previews (WhatsApp, Telegram, iMessage and the like) fetch the page without anyone opening it.
const BOT = /bot|crawl|spider|preview|facebookexternalhit|whatsapp|telegram|slack|discord|linkedin|skype|curl|wget|python|headless/i;

export async function generateMetadata({ params }) {
  const inv = await invitationByToken((await params).token);
  return {
    title: inv ? `Your invitation to ${inv.event_name} | Branded Gallery Dept.` : 'Invitation | Branded Gallery Dept.',
    description: 'A personal invitation from Branded Gallery Dept.',
    robots: { index: false, follow: false },
  };
}

// A member's personal invitation, opened from the link in their SMS.
export default async function InvitationPage({ params }) {
  const { token } = await params;
  const inv = await invitationByToken(token);
  if (!inv) notFound();
  // Count the open only when it is the member: not a link preview, and not the team checking a link.
  const ua = (await headers()).get('user-agent') || '';
  if (!BOT.test(ua) && !(await getUser())) await recordOpen(inv.id);
  return <div className={inviteSerif.variable}><Invitation {...(await invitationView(inv))} /></div>;
}
