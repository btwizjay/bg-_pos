import { q } from '@/lib/db';
import { salesFilters } from '../filters';

// The SKU movement report: every item that left (or came back to) the shop through the till, for the chosen
// days, to check against the paper stock ledgers. Voided bills are left out. Staff see only today.
export function skuReportFilters(sp, user) {
  const view = sp.view === 'items' ? 'items' : 'sku';
  const owner = user.role === 'OWNER';
  // Only dates and cashier apply here; staff are held to today.
  const { f, today, where, params, qs } = salesFilters(owner ? { from: sp.from, to: sp.to, by: sp.by } : {});
  // Branded or unbranded lines only.
  const items = ['branded', 'unbranded'].includes(sp.items) ? sp.items : '';
  const kindWhere = items ? ` AND i.item_kind = '${items === 'branded' ? 'BRANDED' : 'UNBRANDED'}'` : '';
  return { view, owner, f: { ...f, items }, today, where: `${where} AND s.status = 'DONE'${kindWhere}`, params, qs: (extra = {}) => qs({ view: view === 'items' ? 'items' : '', items, ...extra }) };
}

export async function skuGroups({ where, params }) {
  const { rows } = await q(
    `SELECT upper(i.sku) AS sku,
       -- The latest entry that has a description, else the latest entry.
       (array_agg(i.name ORDER BY (i.name <> i.sku) DESC, i.id DESC))[1] AS name,
       bool_or(i.open_sku) AS open,
       bool_or(i.item_kind = 'UNBRANDED') AS unbranded,
       COALESCE(sum(i.qty) FILTER (WHERE s.kind = 'SALE'), 0)::int AS units_out,
       COALESCE(sum(i.qty) FILTER (WHERE s.kind = 'RETURN'), 0)::int AS units_back,
       count(*) FILTER (WHERE s.kind = 'SALE')::int AS entries,
       count(DISTINCT s.id) FILTER (WHERE s.kind = 'SALE')::int AS bills,
       COALESCE(sum(i.total) FILTER (WHERE s.kind = 'SALE'), 0)::bigint AS sold,
       COALESCE(sum(i.total) FILTER (WHERE s.kind = 'RETURN'), 0)::bigint AS refunded,
       min(s.created_at) AS first_at, max(s.created_at) AS last_at
     FROM sales s JOIN sale_items i ON i.sale_id = s.id ${where}
     GROUP BY upper(i.sku) ORDER BY upper(i.sku)`,
    params
  );
  return rows;
}

export async function skuItems({ where, params }) {
  const { rows } = await q(
    `SELECT i.id, upper(i.sku) AS sku, i.name, i.qty, i.unit_price, i.discount, i.total, i.open_sku, i.item_kind, i.quick_sale,
       s.id AS sale_id, s.kind, s.created_at, s.member_id, u.name AS cashier
     FROM sales s JOIN sale_items i ON i.sale_id = s.id LEFT JOIN users u ON u.id = s.created_by
     ${where} ORDER BY s.created_at, i.id LIMIT 20000`,
    params
  );
  return rows;
}
