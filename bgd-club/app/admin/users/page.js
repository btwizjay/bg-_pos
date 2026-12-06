import { q } from '@/lib/db';
import { requireUser } from '@/lib/auth';
import { dateOnly } from '@/lib/format';
import { createUser, updateUser, resetPassword } from '../owner-actions';
import Flash from '../Flash';
import SettingsTabs from '../SettingsTabs';

export default async function Team({ searchParams }) {
  const me = await requireUser('OWNER');
  const sp = await searchParams;
  const { rows: users } = await q('SELECT id, name, email, role, active, created_at FROM users ORDER BY active DESC, role, name');
  return (
    <>
      <SettingsTabs />
      <div className="page-head"><div><h1>Team</h1><p>Owners control everything. Staff can register members, edit details and record purchases.</p></div></div>
      <Flash ok={sp.ok} err={sp.err} />
      <table className="t" style={{ marginBottom: 24 }}>
        <thead><tr><th>Name</th><th>Access</th><th>Status</th><th className="hide-sm">Reset password</th></tr></thead>
        <tbody>
          {users.map((u) => (
            <tr key={u.id}>
              <td>{u.name}{u.id === me.id && <span className="small muted"> (you)</span>}<div className="small muted">{u.email} · since {dateOnly(u.created_at)}</div></td>
              <td colSpan={2}>
                <form action={updateUser} className="actions">
                  <input type="hidden" name="id" value={u.id} />
                  <select name="role" defaultValue={u.role} className="filters" style={{ padding: 8, border: '1px solid var(--limestone)' }}>
                    <option value="STAFF">Cashier</option><option value="MANAGER">Manager</option><option value="OWNER">Owner</option>
                  </select>
                  <label className="check small"><input type="checkbox" name="active" defaultChecked={u.active} /> Active</label>
                  <button className="btn ghost small" type="submit">Save</button>
                </form>
              </td>
              <td className="hide-sm">
                <form action={resetPassword} className="actions">
                  <input type="hidden" name="id" value={u.id} />
                  <input name="password" type="text" placeholder="New password" minLength={10} style={{ padding: 7, border: '1px solid var(--limestone)', width: 150 }} />
                  <button className="btn ghost small" type="submit">Reset</button>
                </form>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <form action={createUser} className="card">
        <h2>Add a team member</h2>
        <div className="form cols">
          <div className="field"><label>Name</label><input name="name" required /></div>
          <div className="field"><label>Email</label><input name="email" type="email" required /></div>
          <div className="field"><label>Access</label><select name="role" defaultValue="STAFF"><option value="STAFF">Cashier</option><option value="MANAGER">Manager</option><option value="OWNER">Owner</option></select></div>
          <div className="field"><label>Temporary password</label><input name="password" type="text" required minLength={10} /><div className="hint">At least 10 characters. Ask them to change it in My account.</div></div>
        </div>
        <div className="actions" style={{ marginTop: 14 }}><button className="btn" type="submit">Add team member</button></div>
      </form>
    </>
  );
}
