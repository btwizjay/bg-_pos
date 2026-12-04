import { cronAllowed } from '@/lib/cron';
import { sendBirthdaySms } from '@/lib/birthdays';

// Daily at 9:00 Sri Lanka time: the birthday SMS.
export const dynamic = 'force-dynamic';

export async function GET(req) {
  if (!cronAllowed(req)) return Response.json({ error: 'Not allowed.' }, { status: 401 });
  return Response.json(await sendBirthdaySms());
}
