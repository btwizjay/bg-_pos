import { logActivity } from '@/lib/db';
import { getUser, isManager } from '@/lib/auth';
import { dateTime, memberNo } from '@/lib/format';
import { receiptNo } from '@/lib/pos-calc';
import { skuReportFilters, skuGroups, skuItems } from '../report';

const esc = (v) => {
  const s = v === null || v === undefined ? '' : String(v);
  // Neutralise spreadsheet formula injection and quote every field. SKUs are text, never numbers to Excel.
  const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
};

// The SKU report as CSV for Excel: one row per SKU (view=sku) or one row per entry (view=items).
// Returns are negative, so a column total is the net.
export async function GET(req) {
  const user = await getUser();
  if (!user) return new Response('Sign in first', { status: 401 });
  if (!isManager(user)) return new Response('Managers only', { status: 403 });
  const r = skuReportFilters(Object.fromEntries(new URL(req.url).searchParams), user);
  let lines;
  if (r.view === 'items') {
    const rows = await skuItems(r);
    lines = [['Time', 'Receipt', 'Type', 'Branded/Unbranded', 'SKU', 'Item', 'In catalogue', 'Qty', 'Unit price', 'Discount', 'Line total', 'Member', 'Cashier']];
    for (const i of rows) {
      const sign = i.kind === 'RETURN' ? -1 : 1;
      lines.push([dateTime(i.created_at), receiptNo({ id: i.sale_id, kind: i.kind }), i.kind === 'RETURN' ? 'Return' : 'Sale', i.quick_sale ? 'Unbranded (quick sale)' : i.item_kind === 'UNBRANDED' ? 'Unbranded' : 'Branded', i.sku, i.name === i.sku ? '' : i.name,
        i.open_sku ? 'No' : 'Yes', sign * i.qty, i.unit_price, i.discount, sign * Number(i.total), i.member_id ? memberNo(i.member_id) : '', i.cashier || '']);
    }
  } else {
    const rows = await skuGroups(r);
    lines = [['SKU', 'Item', 'Branded/Unbranded', 'In catalogue', 'Units out', 'Units back', 'Net units out', 'Entries', 'Bills', 'Sold', 'Refunded', 'Net sales', 'First', 'Last']];
    for (const g of rows) {
      lines.push([g.sku, g.name === g.sku ? '' : g.name, g.unbranded ? 'Unbranded' : 'Branded', g.open ? 'No' : 'Yes', g.units_out, g.units_back, g.units_out - g.units_back, g.entries, g.bills,
        g.sold, g.refunded, Number(g.sold) - Number(g.refunded), dateTime(g.first_at), dateTime(g.last_at)]);
    }
  }
  await logActivity(user.id, 'sales.sku_exported', `${r.view === 'items' ? 'entries' : 'by SKU'}, ${r.f.from} to ${r.f.to}, ${lines.length - 1} rows`);
  const name = `bgd-sku-${r.view === 'items' ? 'entries' : 'report'}-${r.f.from}${r.f.to !== r.f.from ? `-to-${r.f.to}` : ''}.csv`;
  return new Response('﻿' + lines.map((l) => l.map(esc).join(',')).join('\r\n'), {
    headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${name}"`, 'Cache-Control': 'no-store' },
  });
}
