import { q, logActivity } from '@/lib/db';
import { getUser } from '@/lib/auth';
import { memberNo, todayLK } from '@/lib/format';
import { memberFilters } from '@/lib/members';

const esc = (v) => {
  const s = v === null || v === undefined ? '' : String(v);
  // Neutralise spreadsheet formula injection and quote every field.
  const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
};

// Exports the members matching the filters on the Members page (all members when none are set).
export async function GET(req) {
  const user = await getUser();
  if (!user || user.role !== 'OWNER') return new Response('Forbidden', { status: 403 });
  const { where, params, active } = memberFilters(Object.fromEntries(new URL(req.url).searchParams));
  const { rows } = await q(`SELECT m.*, t.name AS tier FROM members m LEFT JOIN tiers t ON t.id = m.tier_id ${where} ORDER BY m.id`, params);
  const head = ['Member number', 'Full name', 'Mobile', 'Email', 'Birthday', 'Home town', 'Tier', 'Tier fixed', 'Founding', 'Total spend', 'Points', 'SMS updates opt in', 'Source', 'Joined', 'Notes'];
  const lines = [head.map(esc).join(',')];
  for (const m of rows) {
    lines.push([
      memberNo(m.id), m.full_name, m.phone, m.email, m.birthday, m.city, m.tier, m.tier_locked ? 'Yes' : 'No',
      m.founding ? 'Yes' : 'No', m.total_spend, m.points_balance, m.marketing_opt_in ? 'Yes' : 'No', m.source,
      new Date(m.created_at).toISOString(), m.notes,
    ].map(esc).join(','));
  }
  await logActivity(user.id, 'members.exported', `${rows.length} rows${active ? ' (filtered)' : ''}`);
  return new Response('﻿' + lines.join('\r\n'), {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="bgd-members-${todayLK()}${active ? '-filtered' : ''}.csv"`,
      'Cache-Control': 'no-store',
    },
  });
}
