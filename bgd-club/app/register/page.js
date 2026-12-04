import { redirect } from 'next/navigation';
import { q } from '@/lib/db';
import { getUser } from '@/lib/auth';
import { getSettings, isFoundingWindow } from '@/lib/settings';
import { normalizePhone, displayPhone } from '@/lib/format';
import RegisterFlow from './RegisterFlow';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Register | Branded Gallery Dept.', robots: { index: false, follow: false } };

// Counter registration: the cashier fills in steps 1 and 2, then turns the screen so the customer agrees in step 3.
export default async function RegisterPage({ searchParams }) {
  const user = await getUser();
  if (!user) redirect('/admin/login?next=/register');
  const sp = await searchParams;
  const s = await getSettings();
  const founding = isFoundingWindow(s);
  const { rows } = founding && s.founding_tier_id ? await q('SELECT name FROM tiers WHERE id = $1', [Number(s.founding_tier_id) || 0]) : { rows: [] };
  const phone = normalizePhone(sp.phone);

  return (
    <RegisterFlow
      initialPhone={phone ? displayPhone(phone) : ''}
      founding={founding}
      foundingTier={rows[0]?.name}
      isOwner={user.role === 'OWNER'}
      privacyText={s.privacy_text}
      userName={user.name}
    />
  );
}
