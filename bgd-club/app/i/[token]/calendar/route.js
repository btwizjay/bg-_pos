import { eventIcs, invitationByToken, inviteUrl } from '@/lib/events';

// "Add to calendar" on the invitation: a calendar file phones open straight into their calendar app.
export async function GET(req, { params }) {
  const { token } = await params;
  const inv = await invitationByToken(token);
  if (!inv) return new Response('Not found', { status: 404 });
  const name = inv.event_name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'event';
  return new Response(eventIcs(inv, inviteUrl(token)), {
    headers: {
      'Content-Type': 'text/calendar; charset=utf-8',
      'Content-Disposition': `attachment; filename="${name}.ics"`,
      'Cache-Control': 'private, no-store',
      'X-Robots-Tag': 'noindex',
    },
  });
}
