import { q } from './db';

// Branded / Unbranded split of what went through the till: bill lines by their kind (and quick sales apart),
// for any bills filter (a WHERE on sales s, with its params). Voided bills are left out.
// Returns rows { kind: 'BRANDED' | 'UNBRANDED' | 'QUICK', unitsOut, unitsBack, sold, refunded, net }.
export async function kindSplit(where, params, db = { query: q }) {
  const { rows } = await db.query(
    `SELECT CASE WHEN i.quick_sale THEN 'QUICK' ELSE i.item_kind END AS kind,
       COALESCE(sum(i.qty) FILTER (WHERE s.kind = 'SALE'), 0)::int AS units_out,
       COALESCE(sum(i.qty) FILTER (WHERE s.kind = 'RETURN'), 0)::int AS units_back,
       COALESCE(sum(i.total) FILTER (WHERE s.kind = 'SALE'), 0)::bigint AS sold,
       COALESCE(sum(i.total) FILTER (WHERE s.kind = 'RETURN'), 0)::bigint AS refunded
     FROM sales s JOIN sale_items i ON i.sale_id = s.id ${where}${/\bwhere\b/i.test(where) ? ' AND' : ' WHERE'} s.status = 'DONE'
     GROUP BY 1`,
    params
  );
  const order = ['BRANDED', 'UNBRANDED', 'QUICK'];
  return order.map((k) => {
    const r = rows.find((x) => x.kind === k) || { units_out: 0, units_back: 0, sold: 0, refunded: 0 };
    return { kind: k, unitsOut: r.units_out, unitsBack: r.units_back, sold: Number(r.sold), refunded: Number(r.refunded), net: Number(r.sold) - Number(r.refunded) };
  });
}

export const KIND_LABEL = { BRANDED: 'Branded', UNBRANDED: 'Unbranded', QUICK: 'Unbranded, quick sales' };

// The unbranded stock report: one row per size/colour with on hand, sold (net of returns, all time), and the
// stock's value at cost and at the selling price. Filters: categoryId, floor.
export async function unbrandedStock({ categoryId = null, floor = null } = {}) {
  const where = ["p.kind = 'UNBRANDED'"];
  const params = [];
  if (categoryId) { params.push(Number(categoryId)); where.push(`p.category_id = $${params.length}`); }
  if (floor) { params.push(floor); where.push(`p.floor = $${params.length}`); }
  const { rows } = await q(
    `SELECT c.name AS category, c.code, p.id AS product_id, p.style_no, p.name AS style, p.floor, v.id, v.size, v.colour, v.sku, v.barcode,
       v.stock, COALESCE(v.price, p.price)::bigint AS price, p.cost::bigint AS cost,
       COALESCE((SELECT sum(CASE WHEN s.kind = 'SALE' THEN i.qty ELSE -i.qty END) FROM sale_items i JOIN sales s ON s.id = i.sale_id
                 WHERE i.variant_id = v.id AND s.status = 'DONE'), 0)::int AS sold
     FROM products p JOIN product_variants v ON v.product_id = p.id LEFT JOIN unbranded_categories c ON c.id = p.category_id
     WHERE ${where.join(' AND ')} ORDER BY c.sort_order NULLS LAST, c.name, p.style_no, v.id`,
    params
  );
  return rows.map((r) => ({ ...r, price: Number(r.price), cost: Number(r.cost), atCost: Math.max(r.stock, 0) * Number(r.cost), atRetail: Math.max(r.stock, 0) * Number(r.price) }));
}
