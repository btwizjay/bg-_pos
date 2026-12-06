import { TZ, dayLK } from '@/lib/format';

const DATE = /^\d{4}-\d{2}-\d{2}$/;

// Filters shared by the Sales page and its CSV export. Without dates it shows today.
export function salesFilters(sp = {}) {
  const today = dayLK();
  const f = {
    from: DATE.test(sp.from || '') ? sp.from : today,
    to: DATE.test(sp.to || '') ? sp.to : today,
    by: String(sp.by || '').replace(/\D/g, ''),
    kind: ['sale', 'return', 'void', 'member', 'walkin'].includes(sp.kind) ? sp.kind : '',
    method: ['CASH', 'CARD', 'BANK', 'POINTS'].includes(sp.method) ? sp.method : '',
    // Bills with branded items, unbranded items, or quick sales.
    items: ['branded', 'unbranded', 'quick'].includes(sp.items) ? sp.items : '',
  };
  const where = [];
  const params = [];
  const day = `(s.created_at AT TIME ZONE '${TZ}')::date`;
  params.push(f.from); where.push(`${day} >= $${params.length}`);
  params.push(f.to); where.push(`${day} <= $${params.length}`);
  if (f.by) { params.push(Number(f.by)); where.push(`s.created_by = $${params.length}`); }
  if (f.kind === 'sale') where.push("s.kind = 'SALE' AND s.status = 'DONE'");
  if (f.kind === 'return') where.push("s.kind = 'RETURN' AND s.status = 'DONE'");
  if (f.kind === 'void') where.push("s.status = 'VOID'");
  if (f.kind === 'member') where.push('s.member_id IS NOT NULL');
  if (f.kind === 'walkin') where.push('s.member_id IS NULL');
  if (f.items === 'branded') where.push("EXISTS (SELECT 1 FROM sale_items y WHERE y.sale_id = s.id AND y.item_kind = 'BRANDED')");
  if (f.items === 'unbranded') where.push("EXISTS (SELECT 1 FROM sale_items y WHERE y.sale_id = s.id AND y.item_kind = 'UNBRANDED')");
  if (f.items === 'quick') where.push('EXISTS (SELECT 1 FROM sale_items y WHERE y.sale_id = s.id AND y.quick_sale)');
  if (f.method) { params.push(f.method); where.push(`EXISTS (SELECT 1 FROM sale_payments x WHERE x.sale_id = s.id AND x.method = $${params.length})`); }
  const qs = (extra = {}) => {
    const u = new URLSearchParams(Object.entries({ ...f, ...extra }).filter(([, v]) => v));
    const s = u.toString();
    return s ? `?${s}` : '';
  };
  return { f, today, where: `WHERE ${where.join(' AND ')}`, params, qs };
}
