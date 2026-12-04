// Tier rules: a member sits in the highest tier whose minimum spend they have reached.
// Founding members never drop below the founding tier. A locked tier is never changed automatically.
export async function listTiers(db) {
  const { rows } = await db.query('SELECT * FROM tiers ORDER BY min_spend ASC, sort_order ASC');
  return rows;
}

export function pickTier(tiers, spend, floorTierId) {
  let picked = null;
  for (const t of tiers) if (t.min_spend <= spend) picked = t;
  const floor = floorTierId ? tiers.find((t) => String(t.id) === String(floorTierId)) : null;
  if (floor && (!picked || floor.min_spend > picked.min_spend)) picked = floor;
  return picked;
}

export async function recomputeMember(db, memberId, foundingTierId) {
  const { rows } = await db.query('SELECT id, total_spend, founding, tier_locked FROM members WHERE id = $1', [memberId]);
  const m = rows[0];
  if (!m || m.tier_locked) return;
  const tiers = await listTiers(db);
  const tier = pickTier(tiers, m.total_spend, m.founding ? foundingTierId : null);
  await db.query('UPDATE members SET tier_id = $1, updated_at = now() WHERE id = $2', [tier ? tier.id : null, memberId]);
}

export async function recomputeAll(db, foundingTierId) {
  const tiers = await listTiers(db);
  const { rows } = await db.query('SELECT id, total_spend, founding FROM members WHERE tier_locked = FALSE');
  for (const m of rows) {
    const tier = pickTier(tiers, m.total_spend, m.founding ? foundingTierId : null);
    await db.query('UPDATE members SET tier_id = $1 WHERE id = $2', [tier ? tier.id : null, m.id]);
  }
  return rows.length;
}
