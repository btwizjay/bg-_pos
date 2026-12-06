import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getUser } from '@/lib/auth';
import { getSettings } from '@/lib/settings';
import { rs } from '@/lib/format';
import { posSettings, openShiftFor, activeTerminals } from '@/lib/pos';
import { startShift } from './actions';
import { listCategories } from '@/lib/unbranded';
import PosTerminal from './PosTerminal';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Point of sale | Branded Gallery Dept.', robots: { index: false, follow: false } };

// The till. With no shift open, the cashier opens one with the float in the drawer; then the till itself.
export default async function PosPage({ searchParams }) {
  const user = await getUser();
  if (!user) redirect('/admin/login?next=/pos');
  const sp = await searchParams;
  const [shift, s] = await Promise.all([openShiftFor(user.id), getSettings()]);

  if (!shift) {
    return (
      <main className="pos-open">
        <div className="pos-open-card">
          <img src="/brand/bgd-logo-dark.png" alt="Branded Gallery Dept." />
          <p className="eyebrow">Point of sale</p>
          <h1>Open the till, {user.name.split(' ')[0]}.</h1>
          <p className="lede">Count the cash in the drawer before the first bill. At the end of the day you count it again and the console shows what it should be.</p>
          {sp.err && <p className="reg-error" role="alert">{sp.err}</p>}
          <form action={startShift}>
            <label className="reg-field">
              <span>Opening float (Rs)</span>
              <input name="float" inputMode="numeric" placeholder="10,000" autoFocus autoComplete="off" />
            </label>
            <button className="reg-next" type="submit">Open shift</button>
          </form>
          <p className="pos-open-foot"><Link href="/admin">Back to the console</Link></p>
        </div>
      </main>
    );
  }

  const ps = posSettings(s);
  const terminals = await activeTerminals();
  const categories = (await listCategories()).map((c) => ({ id: c.id, name: c.name }));
  return (
    <PosTerminal
      user={{ id: user.id, name: user.name, owner: user.role === 'OWNER', manager: user.role === 'OWNER' || user.role === 'MANAGER' }}
      quickSale={ps.quickSale}
      categories={categories}
      shift={{ id: shift.id, openedAt: shift.opened_at.toISOString?.() || String(shift.opened_at) }}
      vatPct={ps.vatPct}
      staffMaxDiscountPct={ps.staffMaxDiscountPct}
      stockLimits={!ps.allowNegativeStock}
      minRedeem={Number(s.points_min_redeem) || 0}
      floatLabel={rs(shift.opening_float)}
      terminals={terminals}
    />
  );
}
