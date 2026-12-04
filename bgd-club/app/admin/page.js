import Link from 'next/link';
import { q } from '@/lib/db';
import { requireUser } from '@/lib/auth';
import { getSettings, isFoundingWindow } from '@/lib/settings';
import { memberNo, dateTime, dateOnly, rs, TZ, waLink, birthdayLabel, todayLK } from '@/lib/format';
import { DAYS_TO_BIRTHDAY_SQL, TODAY_SQL, BIRTHDAY_WINDOWS } from '@/lib/members';
import { smsReady, smsNumber } from '@/lib/sms';
import Flash from './Flash';

export default async function Dashboard({ searchParams }) {
  const user = await requireUser();
  const sp = await searchParams;
  const s = await getSettings();

  const [{ rows: k }, { rows: byTier }, { rows: recent }, { rows: birthdays }] = await Promise.all([
    q(`SELECT
        count(*)::int AS total,
        count(*) FILTER (WHERE founding)::int AS founding,
        count(*) FILTER (WHERE (created_at AT TIME ZONE '${TZ}')::date = (now() AT TIME ZONE '${TZ}')::date)::int AS today,
        count(*) FILTER (WHERE created_at > now() - interval '7 days')::int AS week,
        count(*) FILTER (WHERE marketing_opt_in)::int AS optin,
        coalesce(sum(total_spend),0)::bigint AS spend
       FROM members`),
    q(`SELECT t.name, t.min_spend, count(m.id)::int AS n
       FROM tiers t LEFT JOIN members m ON m.tier_id = t.id
       GROUP BY t.id ORDER BY t.min_spend`),
    q(`SELECT m.id, m.full_name, m.created_at, m.founding, m.source, t.name AS tier
       FROM members m LEFT JOIN tiers t ON t.id = m.tier_id ORDER BY m.created_at DESC LIMIT 8`),
    q(`SELECT m.id, m.full_name, m.phone, m.birthday, t.name AS tier, ${DAYS_TO_BIRTHDAY_SQL} AS days_to_birthday,
         msg.status AS sms_status, msg.error AS sms_error
       FROM members m LEFT JOIN tiers t ON t.id = m.tier_id
       LEFT JOIN messages msg ON msg.member_id = m.id AND msg.kind = 'BIRTHDAY' AND msg.for_date = ${TODAY_SQL}
       WHERE m.birthday IS NOT NULL AND m.birthday <= ${TODAY_SQL} AND ${DAYS_TO_BIRTHDAY_SQL} <= ${BIRTHDAY_WINDOWS.week}
       ORDER BY days_to_birthday, m.full_name LIMIT 10`),
  ]);
  const K = k[0];
  const founding = isFoundingWindow(s);
  const smsOn = s.birthday_sms_on === 'true' && smsReady();
  // What happens with each upcoming birthday's SMS. Only today's birthdays have a message yet.
  const smsLabel = (m) => {
    if (m.sms_status === 'SENT') return 'SMS sent';
    if (m.sms_status === 'FAILED') return <span title={m.sms_error}>SMS failed</span>;
    if (m.sms_status === 'PENDING') return <span title={m.sms_error}>{m.sms_error ? 'SMS not confirmed' : 'Sending SMS'}</span>;
    // A birthday of today's date means born today, almost always a typo, so the job skips it.
    if (!smsOn || m.birthday === todayLK()) return null;
    if (!smsNumber(m.phone)) return <span className="muted">No SMS, overseas number</span>;
    return <span className="muted">{m.days_to_birthday === 0 ? 'SMS at 9:00' : 'SMS on the day'}</span>;
  };

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Dashboard</h1>
          <p>{s.program_name}</p>
        </div>
        <div className="actions">
          <Link className="btn" href="/visit">Returning member</Link>
          <Link className="btn ghost" href="/admin/counter">Counter</Link>
          <Link className="btn ghost" href="/register">Register a member</Link>
        </div>
      </div>
      <Flash err={sp?.err} />
      {(!s.founding_start || !s.founding_end) && user.role === 'OWNER' && (
        <div className="warn">The founding member window is not set, so no one is marked as a founding member yet. <Link href="/admin/settings">Set the dates in Settings.</Link></div>
      )}
      {s.founding_start && s.founding_end && (
        <div className={founding ? 'flash' : 'warn'}>
          Founding window: {dateOnly(s.founding_start)} to {dateOnly(s.founding_end)}. {founding ? 'Open now: new registrations are founding members.' : 'Not open today.'}
        </div>
      )}
      <div className="kpis">
        <div className="kpi"><div className="l">Members</div><div className="v num">{K.total}</div></div>
        <div className="kpi"><div className="l">Founding members</div><div className="v num">{K.founding}</div></div>
        <div className="kpi"><div className="l">Joined today</div><div className="v num">{K.today}</div></div>
        <div className="kpi"><div className="l">Last 7 days</div><div className="v num">{K.week}</div></div>
        <div className="kpi"><div className="l">SMS updates opt in</div><div className="v num">{K.optin}</div></div>
        <div className="kpi"><div className="l">Member spend recorded</div><div className="v num" style={{ fontSize: 20, paddingTop: 8 }}>{rs(K.spend)}</div></div>
      </div>
      <div className="grid2">
        <div className="card">
          <h2>Latest registrations</h2>
          {recent.length === 0 ? <p className="muted small">No members yet. Scan a member tag, or use Register a member, to add the first one.</p> : (
            <table className="t">
              <thead><tr><th>Member</th><th>Tier</th><th className="hide-sm">Joined</th></tr></thead>
              <tbody>
                {recent.map((m) => (
                  <tr key={m.id}>
                    <td><Link href={`/admin/members/${m.id}`}>{m.full_name}</Link><div className="small muted">{memberNo(m.id)}{m.founding ? ' · Founding' : ''}</div></td>
                    <td>{m.tier || <span className="muted">None</span>}</td>
                    <td className="hide-sm small">{dateTime(m.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
        <div className="card">
          <h2>Members by tier</h2>
          <table className="t">
            <thead><tr><th>Tier</th><th className="right">From</th><th className="right">Members</th></tr></thead>
            <tbody>
              {byTier.map((t) => (
                <tr key={t.name}><td>{t.name}</td><td className="right num">{rs(t.min_spend)}</td><td className="right num">{t.n}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <div className="card">
        <div className="actions" style={{ justifyContent: 'space-between', marginBottom: 12 }}>
          <h2 style={{ margin: 0 }}>Birthdays in the next 7 days</h2>
          <Link className="small" href="/admin/members?birthday=month">Next 30 days</Link>
        </div>
        {birthdays.length === 0 ? <p className="muted small">No member birthdays this week.</p> : (
          <table className="t">
            <thead><tr><th>Member</th><th>Birthday</th><th className="hide-sm">Tier</th><th /></tr></thead>
            <tbody>
              {birthdays.map((m) => (
                <tr key={m.id}>
                  <td><Link href={`/admin/members/${m.id}`}>{m.full_name}</Link><div className="small muted">{memberNo(m.id)}</div></td>
                  <td className="small">{birthdayLabel(m)}<div className="small">{smsLabel(m)}</div></td>
                  <td className="hide-sm">{m.tier || <span className="muted">None</span>}</td>
                  <td className="right">{waLink(m.phone) && <a className="btn ghost small" href={waLink(m.phone)} target="_blank" rel="noreferrer">WhatsApp</a>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}
