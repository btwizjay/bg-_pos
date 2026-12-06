import { q, logActivity } from '@/lib/db';
import { getUser } from '@/lib/auth';
import { dateTime } from '@/lib/format';
import { AUDIT_LABELS, auditFilters } from '@/lib/audit';

const esc = (v) => {
  const s = v === null || v === undefined ? '' : String(v);
  const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
};

// Owner: the audit trail for the Activity page's filters as CSV (up to 100,000 rows).
export async function GET(req) {
  const user = await getUser();
  if (!user || user.role !== 'OWNER') return new Response('Forbidden', { status: 403 });
  const { f, where, params } = auditFilters(Object.fromEntries(new URL(req.url).searchParams));
  const { rows } = await q(
    `SELECT a.*, u.name, u.role FROM activity_log a LEFT JOIN users u ON u.id = a.user_id ${where} ORDER BY a.created_at, a.id LIMIT 100000`,
    params
  );
  const lines = [['When', 'Who', 'Role', 'Action', 'Action code', 'Detail', 'About', 'About id']];
  for (const r of rows) lines.push([dateTime(r.created_at), r.name || 'Customer', r.role || '', AUDIT_LABELS[r.action] || r.action, r.action, r.detail, r.entity || '', r.entity_id || '']);
  await logActivity(user.id, 'audit.exported', `${rows.length} rows${f.from || f.to ? `, ${f.from || '…'} to ${f.to || '…'}` : ''}`);
  return new Response('﻿' + lines.map((l) => l.map(esc).join(',')).join('\r\n'), {
    headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="bgd-audit${f.from ? `-${f.from}` : ''}${f.to ? `-to-${f.to}` : ''}.csv"`, 'Cache-Control': 'no-store' },
  });
}
