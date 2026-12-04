import { requireUser } from '@/lib/auth';
import { changeOwnPassword } from '../owner-actions';
import Flash from '../Flash';

export default async function Account({ searchParams }) {
  const user = await requireUser();
  const sp = await searchParams;
  return (
    <>
      <div className="page-head"><div><h1>My account</h1><p>{user.name} · {user.email} · {user.role === 'OWNER' ? 'Owner' : 'Staff'}</p></div></div>
      <Flash ok={sp.ok} err={sp.err} />
      <form action={changeOwnPassword} className="card" style={{ maxWidth: 480 }}>
        <h2>Change password</h2>
        <div className="form">
          <div className="field"><label>Current password</label><input name="current" type="password" autoComplete="current-password" required /></div>
          <div className="field"><label>New password</label><input name="next" type="password" autoComplete="new-password" minLength={10} required /></div>
          <div className="field"><label>Confirm new password</label><input name="confirm" type="password" autoComplete="new-password" minLength={10} required /></div>
          <div className="actions"><button className="btn" type="submit">Change password</button></div>
        </div>
      </form>
    </>
  );
}
