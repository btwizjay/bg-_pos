import { getUser, isManager } from '@/lib/auth';
import { logActivity } from '@/lib/db';
import { unbrandedStock } from '@/lib/reports';

const esc = (v) => {
  const s = v === null || v === undefined ? '' : String(v);
  const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
};

// Managers: the unbranded stock report as CSV, one row per size/colour.
export async function GET(req) {
  const user = await getUser();
  if (!user || !isManager(user)) return new Response('Managers only', { status: 403 });
  const sp = new URL(req.url).searchParams;
  const rows = await unbrandedStock({ categoryId: Number(sp.get('cat')) || null, floor: ['LADIES', 'MENS'].includes(sp.get('floor')) ? sp.get('floor') : null });
  const lines = [['Category', 'Style no', 'Style', 'Floor', 'Size', 'Colour', 'SKU', 'Barcode', 'On hand', 'Sold', 'Price', 'Cost', 'Value at cost', 'Value at retail']];
  for (const r of rows) lines.push([r.category || '', String(r.style_no).padStart(4, '0'), r.style, r.floor || '', r.size, r.colour, r.sku, r.barcode || '', r.stock, r.sold, r.price, r.cost, r.atCost, r.atRetail]);
  await logActivity(user.id, 'unbranded.stock_exported', `${rows.length} rows`);
  return new Response('﻿' + lines.map((l) => l.map(esc).join(',')).join('\r\n'), {
    headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="bgd-unbranded-stock.csv"', 'Cache-Control': 'no-store' },
  });
}
