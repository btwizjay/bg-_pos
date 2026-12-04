import { cronAllowed } from '@/lib/cron';
import { expirePoints } from '@/lib/points';

// Daily: points expire for members with no visit in the months set in Settings.
export const dynamic = 'force-dynamic';

export async function GET(req) {
  if (!cronAllowed(req)) return Response.json({ error: 'Not allowed.' }, { status: 401 });
  return Response.json(await expirePoints());
}
