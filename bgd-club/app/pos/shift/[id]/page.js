import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { getUser } from '@/lib/auth';
import { getSettings } from '@/lib/settings';
import { dateTime } from '@/lib/format';
import { posSettings, shiftSummary } from '@/lib/pos';
import AutoPrint from '../../../register/ticket/[id]/AutoPrint';
import ShiftReport from '../../ShiftReport';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Shift report | Branded Gallery Dept.', robots: { index: false, follow: false } };

// The Z report for the receipt printer. Printed when a shift closes; the owner can print any shift again.
// Staff see only their own shifts.
export default async function ShiftPrint({ params, searchParams }) {
  const user = await getUser();
  if (!user) redirect('/admin/login?next=/pos');
  const id = Number((await params).id);
  if (!Number.isInteger(id)) notFound();
  const { closed } = await searchParams;
  const [sum, s] = await Promise.all([shiftSummary(id), getSettings()]);
  if (!sum) notFound();
  if (user.role !== 'OWNER' && sum.shift.user_id !== user.id) notFound();
  const ps = posSettings(s);
  return (
    <main className="tk-page">
      {closed && <p className="tk-tools" style={{ margin: 0 }}><Link href="/pos" className="btn small">Open a new shift</Link></p>}
      <AutoPrint />
      <article className="ticket receipt">
        <img className="tk-logo" src="/brand/bgd-logo-mono.png" alt={ps.shopName} />
        <p className="rc-kind">Shift report</p>
        <p className="tk-small">Shift {id}{sum.shift.closed_at ? '' : ' (still open)'}</p>
        <ShiftReport sum={sum} />
        <p className="tk-printed">Printed {dateTime(new Date())}</p>
      </article>
    </main>
  );
}
