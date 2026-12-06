import { getUser } from '@/lib/auth';
import { logout } from './login/actions';
import Nav from './Nav';
import CustomerScreenControls from '../register/CustomerScreenControls';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Console | Branded Gallery Dept.', robots: { index: false, follow: false } };

export default async function AdminLayout({ children }) {
  const user = await getUser();
  if (!user) return children; // the login page renders without the shell
  return (
    <div className="admin">
      <aside className="side">
        <img className="side-logo" src="/brand/bgd-logo-dark.png" alt="Branded Gallery Dept." />
        <Nav owner={user.role === 'OWNER'} manager={user.role === 'MANAGER' || user.role === 'OWNER'} />
        {/* The customer screen switch: turn Launch Arc off for a bill, on again afterwards. */}
        <CustomerScreenControls variant="side" />
        {/* Pinned to the bottom of the sidebar, so signing out is always one tap away on any screen height. */}
        <div className="side-foot">
          {/* The name opens My account (change your password). */}
          <a href="/admin/account" className="who" title="My account"><b>{user.name}</b>{user.role === 'OWNER' ? 'Owner' : user.role === 'MANAGER' ? 'Manager' : 'Cashier'} · Account</a>
          <form action={logout}><button type="submit" className="signout">Sign out</button></form>
        </div>
      </aside>
      <main className="main">{children}</main>
    </div>
  );
}
