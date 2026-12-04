import { q } from './db';
import { todayLK } from './format';

export async function getSettings() {
  const { rows } = await q('SELECT key, value FROM settings');
  return Object.fromEntries(rows.map((r) => [r.key, r.value]));
}

export async function setSettings(values) {
  for (const [key, value] of Object.entries(values)) {
    await q('INSERT INTO settings (key, value) VALUES ($1,$2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value', [key, String(value ?? '')]);
  }
}

export function isFoundingWindow(settings, today = todayLK()) {
  const { founding_start: start, founding_end: end } = settings;
  if (!start || !end) return false;
  return start <= today && today <= end;
}
