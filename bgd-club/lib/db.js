import pg from 'pg';

// BIGINT columns come back as numbers (spend values stay well within safe range).
pg.types.setTypeParser(20, (v) => Number(v));
// DATE columns stay as plain YYYY-MM-DD strings, so no timezone shifting.
pg.types.setTypeParser(1082, (v) => v);

const globalForPool = globalThis;
export const pool =
  globalForPool.__bgdPool ||
  new pg.Pool({
    connectionString: process.env.DATABASE_URL,
    max: 5,
    ssl: process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: false } : undefined,
  });
globalForPool.__bgdPool = pool;

export async function q(text, params = []) {
  return pool.query(text, params);
}

export async function tx(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
}

// entity, entityId: optionally what the action was about (for example 'product', 42), for the audit trail.
export async function logActivity(userId, action, detail = '', entity = null, entityId = null) {
  try {
    await q('INSERT INTO activity_log (user_id, action, detail, entity, entity_id) VALUES ($1,$2,$3,$4,$5)', [userId || null, action, detail, entity, entityId]);
  } catch {
    /* logging must never break the main action */
  }
}
