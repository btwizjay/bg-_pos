import { TZ } from './format';

// The audit trail: what every action in activity_log is called, and the filters shared by the Activity page
// and its CSV export.
export const AUDIT_LABELS = {
  'member.registered': 'Member registered by QR', 'member.created': 'Member registered at counter', 'member.updated': 'Member details edited',
  'member.membership': 'Membership changed', 'member.deleted': 'Member deleted', 'purchase.added': 'Purchase recorded', 'purchase.refunded': 'Refund recorded',
  'purchase.edited': 'Purchase corrected', 'purchase.deleted': 'Purchase removed',
  'tier.created': 'Tier added', 'tier.updated': 'Tier edited', 'tier.deleted': 'Tier deleted', 'settings.updated': 'Settings changed',
  'user.login': 'Signed in', 'user.created': 'Team member added', 'user.updated': 'Team member changed', 'user.password_reset': 'Password reset',
  'user.password_changed': 'Password changed', 'members.exported': 'Members exported',
  'sms.birthdays': 'Birthday SMS sent', 'sms.test': 'Test SMS sent', 'sms.sent': 'SMS sent to member', 'sms.welcome': 'Welcome SMS sent',
  'broadcast.created': 'Broadcast started', 'broadcast.done': 'Broadcast finished', 'broadcast.stopped': 'Broadcast stopped',
  'points.code_sent': 'Points code sent', 'points.redeemed': 'Points used', 'points.adjusted': 'Points adjusted', 'points.expired': 'Points expired',
  'sale.completed': 'Sale', 'sale.returned': 'Return', 'sale.voided': 'Bill voided', 'sale.quick_sale': 'Quick sale',
  'shift.opened': 'Shift opened', 'shift.closed': 'Shift closed', 'shift.drawer_opened': 'Drawer opened (no sale)',
  'sales.exported': 'Sales exported', 'sales.sku_exported': 'SKU report exported',
  'product.created': 'Product added', 'product.updated': 'Product edited', 'product.deleted': 'Product deleted', 'product.imported': 'Products imported',
  'product.variant_added': 'Variant added', 'product.variant_updated': 'Variant edited', 'product.barcode_linked': 'Barcode linked (branded)',
  'stock.received': 'Stock received', 'stock.counted': 'Stock count (adjustment)',
  'grn.created': 'GRN started', 'grn.posted': 'GRN posted', 'grn.voided': 'GRN voided', 'grn.updated': 'GRN edited', 'grn.deleted': 'GRN draft deleted',
  'unbranded.style_created': 'Unbranded style created', 'unbranded.style_updated': 'Unbranded style edited', 'unbranded.price_changed': 'Unbranded price changed',
  'unbranded.style_duplicated': 'Unbranded style duplicated', 'unbranded.intake': 'Unbranded stock intake',
  'unbranded.barcode_linked': 'Old sticker linked', 'unbranded.barcode_unlinked': 'Old sticker unlinked',
  'unbranded.category_created': 'Category added', 'unbranded.category_updated': 'Category edited',
  'unbranded.labels_printed': 'Labels printed', 'unbranded.stock_exported': 'Unbranded stock exported',
  'approval.granted': 'Manager approval', 'approval.refused': 'Manager approval refused', 'audit.exported': 'Audit trail exported',
};

// Groups of actions for the filter.
export const AUDIT_AREAS = {
  sales: ['sale.', 'shift.'], unbranded: ['unbranded.'], stock: ['stock.', 'grn.', 'product.'], approvals: ['approval.'],
  members: ['member.', 'purchase.', 'points.', 'sms.', 'broadcast.'], team: ['user.', 'settings.', 'tier.', 'audit.'],
};
export const AREA_LABELS = { sales: 'Sales and shifts', unbranded: 'Unbranded', stock: 'Stock and products', approvals: 'Manager approvals', members: 'Members and points', team: 'Team and settings' };

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export function auditFilters(sp = {}) {
  const f = {
    who: String(sp.who || ''),
    what: AUDIT_LABELS[sp.what] ? sp.what : '',
    area: AUDIT_AREAS[sp.area] ? sp.area : '',
    q: String(sp.q || '').trim().slice(0, 100),
    from: DATE.test(sp.from || '') ? sp.from : '',
    to: DATE.test(sp.to || '') ? sp.to : '',
  };
  const where = [];
  const params = [];
  if (f.who === 'none') where.push('a.user_id IS NULL');
  else if (f.who) { params.push(Number(f.who) || 0); where.push(`a.user_id = $${params.length}`); }
  if (f.what) { params.push(f.what); where.push(`a.action = $${params.length}`); }
  if (f.area) {
    const ors = AUDIT_AREAS[f.area].map((p) => { params.push(`${p}%`); return `a.action LIKE $${params.length}`; });
    where.push(`(${ors.join(' OR ')})`);
  }
  if (f.q) { params.push(`%${f.q}%`); where.push(`a.detail ILIKE $${params.length}`); }
  const day = `(a.created_at AT TIME ZONE '${TZ}')::date`;
  if (f.from) { params.push(f.from); where.push(`${day} >= $${params.length}`); }
  if (f.to) { params.push(f.to); where.push(`${day} <= $${params.length}`); }
  const qs = (extra = {}) => {
    const u = new URLSearchParams(Object.entries({ ...f, ...extra }).filter(([, v]) => v));
    const s = u.toString();
    return s ? `?${s}` : '';
  };
  return { f, where: where.length ? `WHERE ${where.join(' AND ')}` : '', params, qs, active: Object.values(f).some(Boolean) };
}
