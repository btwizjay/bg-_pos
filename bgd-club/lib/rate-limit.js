// Simple in-memory limiter. Enough to stop casual abuse on a single server instance.
const hits = globalThis.__bgdHits || new Map();
globalThis.__bgdHits = hits;

export function allow(key, limit = 8, windowMs = 10 * 60 * 1000) {
  const now = Date.now();
  const list = (hits.get(key) || []).filter((t) => now - t < windowMs);
  if (list.length >= limit) { hits.set(key, list); return false; }
  list.push(now);
  hits.set(key, list);
  return true;
}
