import { redirect } from 'next/navigation';
import { getUser } from '@/lib/auth';
import { getSettings } from '@/lib/settings';
import CustomerScreen from './CustomerScreen';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Customer screen | Branded Gallery Dept.', robots: { index: false, follow: false } };

// The customer-facing monitor on the POS. Opened by the cashier from the registration screen, in the same
// signed-in browser, and moved onto the customer display. It shows only Launch Arc, the agreement and the card.
export default async function DisplayPage({ searchParams }) {
  if (!(await getUser())) redirect('/admin/login?next=/display');
  const s = await getSettings();
  const { setup } = await searchParams;
  return (
    <CustomerScreen
      heading={s.welcome_heading}
      eventLine={s.event_line}
      message={s.welcome_text}
      privacyText={s.privacy_text}
      setup={setup === '1'}
    />
  );
}
