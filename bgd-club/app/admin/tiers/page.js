import { q } from '@/lib/db';
import { requireUser } from '@/lib/auth';
import { getSettings } from '@/lib/settings';
import { rs } from '@/lib/format';
import { saveTier, deleteTier } from '../owner-actions';
import Flash from '../Flash';
import SettingsTabs from '../SettingsTabs';

export default async function Tiers({ searchParams }) {
  await requireUser('OWNER');
  const sp = await searchParams;
  const s = await getSettings();
  const { rows: tiers } = await q(`SELECT t.*, count(m.id)::int AS n FROM tiers t LEFT JOIN members m ON m.tier_id = t.id GROUP BY t.id ORDER BY t.min_spend`);
  return (
    <>
      <SettingsTabs />
      <div className="page-head"><div><h1>Tiers</h1><p>Members move up automatically once their recorded spend reaches a tier&apos;s threshold. Spend is counted over the life of the membership.</p></div></div>
      <Flash ok={sp.ok} err={sp.err} />
      <div className="card">
        <h2>How tiers work</h2>
        <ul className="rules">
          <li>A member&apos;s spend is the total of every purchase recorded since they joined, less any refunds. It never resets by date.</li>
          <li>A member sits in the highest tier whose threshold their spend has reached, so they move up as soon as a bill takes them over it.</li>
          <li>A member only moves down if their spend falls: a refund, a corrected or removed purchase, or a threshold you raise here.</li>
          <li>Founding members never drop below the founding tier. A member you fix at a tier on their page never changes automatically.</li>
          <li>Every purchase also earns points: the tier&apos;s points for each full Rs 100, at the tier the member was in before the bill. A point is worth Rs 1 at the counter. A refund takes back points at the rate the member earned them.</li>
        </ul>
      </div>
      {tiers.map((t) => (
        <form key={t.id} action={saveTier} className="card">
          <input type="hidden" name="id" value={t.id} />
          <div className="actions" style={{ justifyContent: 'space-between', marginBottom: 12 }}>
            <h2 style={{ margin: 0 }}>{t.name} {String(s.founding_tier_id) === String(t.id) && <span className="pill red" style={{ marginLeft: 8 }}>Founding tier</span>}</h2>
            <span className="small muted">{t.n} {t.n === 1 ? 'member' : 'members'} · from {rs(t.min_spend)}</span>
          </div>
          <div className="form cols">
            <div className="field"><label>Name</label><input name="name" defaultValue={t.name} required /></div>
            <div className="field"><label>Reached at total spend (Rs)</label><input name="min_spend" inputMode="numeric" defaultValue={t.min_spend} /></div>
            <div className="field"><label>Points per Rs 100 spent</label><input name="points_per_100" inputMode="numeric" defaultValue={t.points_per_100} /><div className="hint">A Rs 10,000 bill earns {(100 * t.points_per_100).toLocaleString('en-LK')} points, worth Rs {(100 * t.points_per_100).toLocaleString('en-LK')} ({t.points_per_100}% back).</div></div>
            <div className="field" style={{ gridColumn: '1 / -1' }}><label>Benefits, one per line</label><textarea name="benefits" defaultValue={t.benefits} /></div>
          </div>
          <div className="actions" style={{ marginTop: 14 }}>
            <button className="btn" type="submit">Save</button>
            <button className="btn danger" type="submit" formAction={deleteTier}>Delete tier</button>
          </div>
        </form>
      ))}
      <form action={saveTier} className="card">
        <h2>Add a tier</h2>
        <div className="form cols">
          <div className="field"><label>Name</label><input name="name" required placeholder="e.g. Deviation" /></div>
          <div className="field"><label>Reached at total spend (Rs)</label><input name="min_spend" inputMode="numeric" placeholder="400000" /></div>
          <div className="field"><label>Points per Rs 100 spent</label><input name="points_per_100" inputMode="numeric" placeholder="3" /></div>
          <div className="field" style={{ gridColumn: '1 / -1' }}><label>Benefits, one per line</label><textarea name="benefits" /></div>
        </div>
        <div className="actions" style={{ marginTop: 14 }}><button className="btn" type="submit">Add tier</button></div>
      </form>
    </>
  );
}
