import { redirect } from 'next/navigation';
import { getUser } from '@/lib/auth';
import VisitShell from './VisitShell';
import FindMember from './FindMember';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Returning member | Branded Gallery Dept.', robots: { index: false, follow: false } };

// Step 1 of a returning member's visit: find them by ticket scan, mobile number or member number.
export default async function VisitPage({ searchParams }) {
  const user = await getUser();
  if (!user) redirect('/admin/login?next=/visit');
  const { q } = await searchParams;
  return (
    <VisitShell step={1} userName={user.name}>
      <FindMember initialQuery={String(q || '')} />
    </VisitShell>
  );
}
