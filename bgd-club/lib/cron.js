import { timingSafeEqual } from 'node:crypto';

// The daily jobs in app/api/cron are called by Vercel Cron (see vercel.json), or by n8n or any scheduler
// elsewhere, with the header "Authorization: Bearer <CRON_SECRET>".
export function cronAllowed(req) {
  const secret = process.env.CRON_SECRET;
  if (!secret || secret.length < 16) return false;
  const given = Buffer.from(req.headers.get('authorization') || '');
  const expected = Buffer.from(`Bearer ${secret}`);
  return given.length === expected.length && timingSafeEqual(given, expected);
}
