import { redirect } from 'next/navigation';
import { getUser, safeNext } from '@/lib/auth';
import LoginForm from './LoginForm';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Sign in | Branded Gallery Dept. Console' };

export default async function LoginPage({ searchParams }) {
  const next = safeNext((await searchParams).next);
  if (await getUser()) redirect(next);
  return (
    <main className="login">
      <div className="login-card">
        <img src="/brand/bgd-logo-dark.png" alt="Branded Gallery Dept." />
        <h1>Members console</h1>
        <LoginForm next={next} />
      </div>
    </main>
  );
}
