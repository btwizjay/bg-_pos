import { TZ, parseMemberNo, dayLK, normalizePhone, rs } from './format';
import { listTiers, pickTier, recomputeMember } from './tiers';
import { pointsForPurchase } from './points';

const clean = (v, max = 120) => String(v ?? '').trim().replace(/\s+/g, ' ').slice(0, max);

// Member details from a registration or edit form.
export function readMemberFields(formData) {
  return {
    fullName: clean(formData.get('fullName'), 80),
    phone: normalizePhone(formData.get('phone')),
    email: clean(formData.get('email'), 120).toLowerCase() || null,
    birthday: clean(formData.get('birthday'), 10) || null,
    city: clean(formData.get('city'), 60) || null,
    marketing: formData.get('marketing') === 'on',
    notes: String(formData.get('notes') || '').trim().slice(0, 2000),
  };
}

// Returns the first problem as a message, or null when the details are fine.
export function validateMember(f) {
  if (f.fullName.length < 2) return 'Enter the full name.';
  if (!f.phone) return 'Enter a valid mobile number, for example 077 123 4567. Overseas numbers start with +.';
  if (f.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email)) return 'Check the email address.';
  if (f.birthday && (!/^\d{4}-\d{2}-\d{2}$/.test(f.birthday) || f.birthday > dayLK())) return 'Check the birthday.';
  return null;
}

// Inserts a new member at the right starting tier and returns their id. A duplicate mobile throws code 23505.
export async function insertMember(db, f, { founding, foundingTierId, source = 'STAFF' }) {
  const tier = pickTier(await listTiers(db), 0, founding ? foundingTierId : null);
  const { rows } = await db.query(
    `INSERT INTO members (full_name, phone, email, birthday, city, founding, source, tier_id, consent_at, marketing_opt_in, notes)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8, now(), $9, $10) RETURNING id`,
    [f.fullName, f.phone, f.email, f.birthday, f.city, founding, source, tier ? tier.id : null, f.marketing, f.notes]
  );
  return rows[0].id;
}

// Owners can correct any purchase. Staff can correct the ones they recorded themselves, on the same day.
export function canEditPurchase(user, p) {
  if (user.role === 'OWNER') return true;
  return p.created_by === user.id && dayLK(p.created_at) === dayLK();
}

// Today in Sri Lanka, as SQL.
export const TODAY_SQL = `(now() AT TIME ZONE '${TZ}')::date`;

// The member's next birthday (today counts), as SQL. Expects the members table aliased as m.
const years = `date_part('year', age(${TODAY_SQL}, m.birthday))::int`;
export const NEXT_BIRTHDAY_SQL = `(CASE WHEN (m.birthday + make_interval(years => ${years}))::date = ${TODAY_SQL} THEN ${TODAY_SQL}
  ELSE (m.birthday + make_interval(years => ${years} + 1))::date END)`;
export const DAYS_TO_BIRTHDAY_SQL = `(${NEXT_BIRTHDAY_SQL} - ${TODAY_SQL})`;

export const BIRTHDAY_WINDOWS = { week: 7, month: 30 };

// Filters shared by the members list, the CSV export and the counter search.
export function memberFilters(sp = {}) {
  const f = {
    q: String(sp.q || '').trim(),
    tier: String(sp.tier || ''),
    founding: String(sp.founding || ''),
    whatsapp: String(sp.whatsapp || ''),
    birthday: BIRTHDAY_WINDOWS[sp.birthday] ? String(sp.birthday) : '',
  };
  const where = [];
  const params = [];
  if (f.q) {
    const id = parseMemberNo(f.q);
    const digits = f.q.replace(/\D/g, '');
    params.push(`%${f.q}%`);
    let cond = `(m.full_name ILIKE $${params.length} OR m.email ILIKE $${params.length}`;
    // "BGD-0012" is a member number, not part of a mobile number.
    if (digits.length >= 4 && !/bgd/i.test(f.q)) { params.push(`%${digits.replace(/^(94|0)/, '')}%`); cond += ` OR m.phone LIKE $${params.length}`; }
    if (id) { params.push(id); cond += ` OR m.id = $${params.length}`; }
    where.push(cond + ')');
  }
  if (f.tier === 'none') where.push('m.tier_id IS NULL');
  else if (f.tier) { params.push(Number(f.tier) || 0); where.push(`m.tier_id = $${params.length}`); }
  if (f.founding === 'yes') where.push('m.founding');
  if (f.founding === 'no') where.push('NOT m.founding');
  if (f.whatsapp === 'yes') where.push('m.marketing_opt_in');
  if (f.whatsapp === 'no') where.push('NOT m.marketing_opt_in');
  if (f.birthday) where.push(`m.birthday IS NOT NULL AND m.birthday <= ${TODAY_SQL} AND ${DAYS_TO_BIRTHDAY_SQL} <= ${BIRTHDAY_WINDOWS[f.birthday]}`);

  const active = Boolean(f.q || f.tier || f.founding || f.whatsapp || f.birthday);
  const qs = (page = 1) => {
    const u = new URLSearchParams();
    for (const [k, v] of Object.entries(f)) if (v) u.set(k, v);
    if (page > 1) u.set('page', String(page));
    const s = u.toString();
    return s ? `?${s}` : '';
  };
  return {
    f,
    active,
    params,
    where: where.length ? `WHERE ${where.join(' AND ')}` : '',
    // Upcoming birthdays read best soonest first; everything else newest first.
    order: f.birthday ? `${DAYS_TO_BIRTHDAY_SQL} ASC, m.full_name` : 'm.created_at DESC',
    qs,
  };
}

// The data a member card needs, as plain values, so it can also be sent to the customer screen.
// `tiers` is every tier, lowest threshold first; it gives the card its colour and the trajectory its ladder.
export function cardData(m, tiers = []) {
  const lines = String(m.benefits || '').split('\n').map((b) => b.trim()).filter(Boolean);
  // "Everything in Launch" becomes a short "Plus everything in Launch." note under the tier's own benefits.
  const inherited = lines.map((l) => /^everything in (.+)$/i.exec(l)?.[1]).find(Boolean) || null;
  const rank = tiers.findIndex((t) => t.id === m.tier_id);
  const current = tiers[rank];
  const spend = Number(m.total_spend) || 0;
  const next = tiers.find((t) => t.min_spend > Math.max(current ? current.min_spend : -1, spend)) || null;
  return {
    memberNo: `BGD-${String(m.id).padStart(4, '0')}`,
    firstName: m.full_name.split(' ')[0],
    fullName: m.full_name,
    tier: m.tier || null,
    founding: Boolean(m.founding),
    marketing: Boolean(m.marketing_opt_in),
    spend,
    points: Number(m.points_balance) || 0,
    since: new Intl.DateTimeFormat('en-GB', { timeZone: TZ, month: 'short', year: 'numeric' }).format(new Date(m.created_at)),
    benefits: lines.filter((l) => !/^everything in /i.test(l)),
    inherited,
    ladder: tiers.map((t) => ({ name: t.name, minSpend: Number(t.min_spend) })),
    rank,
    next: next ? { name: next.name, toGo: next.min_spend - spend } : null,
  };
}

// Keeps total spend equal to the sum of the member's purchases and refunds (never below zero).
export async function refreshSpend(db, memberId) {
  await db.query(
    `UPDATE members SET total_spend = GREATEST((SELECT COALESCE(sum(amount), 0) FROM purchases WHERE member_id = $1), 0), updated_at = now() WHERE id = $1`,
    [memberId]
  );
}

// A purchase or refund that cannot be recorded, with a message for the cashier.
export class PurchaseRefused extends Error {}

// Records a purchase (or a refund, stored as a negative amount), then updates the member's points, spend and tier.
// Used by the Counter, the member page and the returning member screen. Run it inside tx(). Returns the entry id.
export async function recordPurchase(db, { memberId, amount, refund = false, note = '', userId, foundingTierId }) {
  // The tier before this bill sets its points rate.
  const { rows } = await db.query(
    'SELECT m.total_spend, t.points_per_100 FROM members m LEFT JOIN tiers t ON t.id = m.tier_id WHERE m.id=$1 FOR UPDATE OF m',
    [memberId]
  );
  if (!rows[0]) throw new PurchaseRefused('That member no longer exists.');
  if (refund && amount > rows[0].total_spend) throw new PurchaseRefused(`A refund cannot be more than the member's recorded spend of ${rs(rows[0].total_spend)}.`);
  const { rows: added } = await db.query(
    'INSERT INTO purchases (member_id, amount, note, created_by) VALUES ($1,$2,$3,$4) RETURNING id',
    [memberId, refund ? -amount : amount, note, userId]
  );
  await pointsForPurchase(db, { memberId, purchaseId: added[0].id, amount: refund ? -amount : amount, per100: rows[0].points_per_100, userId });
  await refreshSpend(db, memberId);
  await recomputeMember(db, memberId, foundingTierId);
  return added[0].id;
}
