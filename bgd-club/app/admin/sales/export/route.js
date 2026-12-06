import { q, logActivity } from '@/lib/db';
import { getUser } from '@/lib/auth';
import { memberNo, dateTime } from '@/lib/format';
import { receiptNo, PAY_METHODS } from '@/lib/pos-calc';
import { salesFilters } from '../filters';

const esc = (v) => {
  const s = v === null || v === undefined ? '' : String(v);
  // Neutralise spreadsheet formula injection and quote every field.
  const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
};

// Owner: the bills on the Sales page for its filters, one row per bill, for the accountant.
export async function GET(req) {
  const user = await getUser();
  if (!user || user.role !== 'OWNER') return new Response('Forbidden', { status: 403 });
  const { f, where, params } = salesFilters(Object.fromEntries(new URL(req.url).searchParams));
  const { rows } = await q(
    `SELECT s.*, m.full_name, u.name AS cashier,
       (SELECT sum(qty) FROM sale_items WHERE sale_id = s.id)::int AS units,
       (SELECT json_object_agg(method, amount) FROM sale_payments WHERE sale_id = s.id) AS pay,
       (SELECT COALESCE(sum(total) FILTER (WHERE item_kind = 'BRANDED'), 0) FROM sale_items WHERE sale_id = s.id)::bigint AS branded,
       (SELECT COALESCE(sum(total) FILTER (WHERE item_kind = 'UNBRANDED'), 0) FROM sale_items WHERE sale_id = s.id)::bigint AS unbranded,
       (SELECT bool_or(quick_sale) FROM sale_items WHERE sale_id = s.id) AS quick
     FROM sales s LEFT JOIN members m ON m.id = s.member_id LEFT JOIN users u ON u.id = s.created_by
     ${where} ORDER BY s.created_at LIMIT 50000`,
    params
  );
  const methods = Object.keys(PAY_METHODS);
  const head = ['Receipt', 'Type', 'Status', 'Date', 'Original bill', 'Member number', 'Member', 'Items', 'Branded lines', 'Unbranded lines', 'Quick sale', 'Subtotal', 'Discount', 'Total', 'VAT included', ...methods.map((m) => PAY_METHODS[m]), 'Change', 'Cashier', 'Note'];
  const lines = [head.map(esc).join(',')];
  for (const s of rows) {
    const sign = s.kind === 'RETURN' ? -1 : 1;
    lines.push([
      receiptNo(s), s.kind === 'RETURN' ? 'Return' : 'Bill', s.status === 'VOID' ? 'Void' : 'Done', dateTime(s.created_at),
      s.original_sale_id ? receiptNo({ id: s.original_sale_id, kind: 'SALE' }) : '',
      s.member_id ? memberNo(s.member_id) : '', s.full_name || '', s.units, sign * Number(s.branded), sign * Number(s.unbranded), s.quick ? 'Yes' : '',
      sign * s.subtotal, sign * s.discount, sign * s.total, sign * s.vat,
      ...methods.map((m) => (s.pay?.[m] ? sign * Number(s.pay[m]) : '')),
      s.change_given || '', s.cashier || '', s.note,
    ].map(esc).join(','));
  }
  await logActivity(user.id, 'sales.exported', `${rows.length} rows, ${f.from} to ${f.to}`);
  return new Response('﻿' + lines.join('\r\n'), {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="bgd-sales-${f.from}${f.to !== f.from ? `-to-${f.to}` : ''}.csv"`,
      'Cache-Control': 'no-store',
    },
  });
}
