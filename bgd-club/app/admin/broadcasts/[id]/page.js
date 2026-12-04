import Link from 'next/link';
import { notFound } from 'next/navigation';
import { q } from '@/lib/db';
import { requireUser } from '@/lib/auth';
import { dateTime, displayPhone, memberNo, pts, smsParts } from '@/lib/format';
import { broadcastProgress } from '@/lib/broadcasts';
import { stopBroadcastAction } from '../actions';
import Flash from '../../Flash';
import BroadcastRunner from '../BroadcastRunner';

const STATUS = { SENDING: 'Sending', DONE: 'Sent', STOPPED: 'Stopped' };
const PROBLEMS_SHOWN = 50;

export default async function Broadcast({ params, searchParams }) {
  await requireUser('OWNER');
  const id = Number((await params).id);
  const sp = await searchParams;
  if (!Number.isInteger(id)) notFound();
  const [{ rows }, progress, { rows: problems }, { rows: bodies }] = await Promise.all([
    q('SELECT b.*, u.name AS by_name FROM broadcasts b LEFT JOIN users u ON u.id = b.created_by WHERE b.id = $1', [id]),
    broadcastProgress(id),
    q(`SELECT g.member_id, g.phone, g.status, g.error, m.full_name FROM messages g LEFT JOIN members m ON m.id = g.member_id
       WHERE g.broadcast_id = $1 AND (g.status = 'FAILED' OR (g.status = 'PENDING' AND g.error <> ''))
       ORDER BY g.id LIMIT ${PROBLEMS_SHOWN}`, [id]),
    q('SELECT body FROM messages WHERE broadcast_id = $1', [id]),
  ]);
  const b = rows[0];
  if (!b) notFound();
  const credits = bodies.reduce((sum, r) => sum + smsParts(r.body).parts, 0);

  return (
    <>
      <div className="page-head">
        <div>
          <p className="small muted" style={{ margin: 0 }}><Link href="/admin/broadcasts">Broadcasts</Link> / {dateTime(b.created_at)}</p>
          <h1>Broadcast</h1>
          <p>{b.audience} · {pts(b.recipients)} {b.recipients === 1 ? 'member' : 'members'} · {pts(credits)} SMS credits · by {b.by_name || 'someone no longer on the team'}{b.event_id && <> · <Link href={`/admin/events/${b.event_id}`}>Guest list</Link></>}</p>
        </div>
        <div className="actions"><span className="pill dark">{STATUS[b.status]}</span></div>
      </div>
      <Flash ok={sp.ok} err={sp.err} />

      <div className="card">
        <h2>Message</h2>
        <p className="small" style={{ whiteSpace: 'pre-wrap', marginTop: 0 }}>{b.body}</p>
        {b.status === 'SENDING' && (
          <>
            <BroadcastRunner id={b.id} initial={progress} />
            <form action={stopBroadcastAction} style={{ marginTop: 14 }}>
              <input type="hidden" name="id" value={b.id} />
              <button className="btn danger small" type="submit">Stop the broadcast</button>
            </form>
          </>
        )}
        <dl className="dl" style={{ marginTop: 16 }}>
          <dt>Sent</dt><dd className="num">{pts(progress.sent)}</dd>
          <dt>Failed</dt><dd className="num">{pts(progress.failed)}</dd>
          {progress.unconfirmed > 0 && <><dt>Not confirmed</dt><dd className="num">{pts(progress.unconfirmed)} <span className="small muted">(Text.lk did not answer; check its dashboard)</span></dd></>}
          {progress.queued + progress.sending > 0 && <><dt>Still to send</dt><dd className="num">{pts(progress.queued + progress.sending)}</dd></>}
          {b.finished_at && <><dt>Finished</dt><dd>{dateTime(b.finished_at)}</dd></>}
        </dl>
      </div>

      {problems.length > 0 && (
        <div className="card">
          <h2>Not sent</h2>
          <table className="t">
            <thead><tr><th>Member</th><th>Mobile</th><th>Reason</th></tr></thead>
            <tbody>
              {problems.map((r) => (
                <tr key={r.member_id}>
                  <td>{r.full_name ? <Link href={`/admin/members/${r.member_id}`}>{r.full_name}</Link> : 'Deleted member'}<div className="small muted">{memberNo(r.member_id)}</div></td>
                  <td className="num small">{displayPhone(r.phone)}</td>
                  <td className="small">{r.error}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {problems.length === PROBLEMS_SHOWN && <p className="small muted">The first {PROBLEMS_SHOWN}.</p>}
        </div>
      )}
    </>
  );
}
