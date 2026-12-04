import { getUser } from '@/lib/auth';
import { qrPng, qrSvg } from '@/lib/qr';

export async function GET(req) {
  if (!(await getUser())) return new Response('Unauthorised', { status: 401 });
  const { searchParams } = new URL(req.url);
  const inverted = searchParams.get('inverted') === '1';
  const suffix = inverted ? '-inverted' : '';
  if (searchParams.get('format') === 'png') {
    const buf = await qrPng({ inverted });
    return new Response(buf, { headers: { 'Content-Type': 'image/png', 'Content-Disposition': `attachment; filename="bgd-join-qr${suffix}.png"` } });
  }
  const svg = await qrSvg({ inverted });
  return new Response(svg, { headers: { 'Content-Type': 'image/svg+xml', 'Content-Disposition': `attachment; filename="bgd-join-qr${suffix}.svg"` } });
}
