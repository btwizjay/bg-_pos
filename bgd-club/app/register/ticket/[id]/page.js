import { notFound, redirect } from 'next/navigation';
import { q } from '@/lib/db';
import { getUser } from '@/lib/auth';
import { getSettings } from '@/lib/settings';
import { rs, dateOnly, dateTime, displayPhone, pts } from '@/lib/format';
import { cardData } from '@/lib/members';
import { memberQrSvg } from '@/lib/qr';
import LaunchArcText from '../../../LaunchArcText';
import AutoPrint from './AutoPrint';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Member ticket | Branded Gallery Dept.', robots: { index: false, follow: false } };

// "077 123 4567" becomes "077 ••• 4567": enough for the customer to recognise, not a full number on paper.
function maskPhone(phone) {
  const shown = displayPhone(phone);
  const m = /^(\S+) \S+ (\S+)$/.exec(shown);
  return m ? `${m[1]} ••• ${m[2]}` : shown.replace(/\d(?=\d{4})/g, '•');
}

// The black "MEMBERS CLUB" band, split by the diagonal cut from the B mark. SVG, so it prints even when the
// print dialog's "Background graphics" is off.
function Band() {
  return (
    <svg className="tk-band" viewBox="0 0 720 84" aria-hidden="true">
      <polygon points="0,0 600,0 540,84 0,84" />
      <polygon points="624,0 720,0 720,84 564,84" />
      <text x="270" y="55" textAnchor="middle">MEMBERS CLUB</text>
    </svg>
  );
}

// The trajectory as a drawing: every tier on one line, filled up to the member's tier.
function Trajectory({ ladder, rank }) {
  if (ladder.length < 2) return null;
  const x = (i) => 30 + (i * 620) / (ladder.length - 1);
  return (
    <svg className="tk-arc" viewBox="0 0 680 92" aria-hidden="true">
      <line x1={x(0)} y1="22" x2={x(ladder.length - 1)} y2="22" className="track" />
      {rank > 0 && <line x1={x(0)} y1="22" x2={x(rank)} y2="22" className="fill" />}
      {ladder.map((t, i) => (
        <g key={t.name}>
          <circle cx={x(i)} cy="22" r={i === rank ? 15 : 10} className={i <= rank ? 'on' : 'off'} />
          <text x={x(i)} y="72" textAnchor={i === 0 ? 'start' : i === ladder.length - 1 ? 'end' : 'middle'} dx={i === 0 ? -22 : i === ladder.length - 1 ? 22 : 0} className={i === rank ? 'here' : ''}>
            {t.name}
          </text>
        </g>
      ))}
    </svg>
  );
}

// A line of fine diagonal hatching: the B mark's cut, repeated.
function Hatch() {
  return (
    <svg className="tk-hatch" viewBox="0 0 720 24" preserveAspectRatio="none" aria-hidden="true">
      {Array.from({ length: 48 }, (_, i) => <line key={i} x1={i * 15} y1="24" x2={i * 15 + 15} y2="0" />)}
    </svg>
  );
}

// The member ticket for the counter's receipt printer (80 mm thermal): black on white, one column.
// Its QR code is the member number, which the Zebra scanner reads straight into the Counter search.
export default async function Ticket({ params }) {
  const user = await getUser();
  if (!user) redirect('/admin/login?next=/register');
  const id = Number((await params).id);
  if (!Number.isInteger(id)) notFound();
  const [{ rows }, { rows: tiers }, s] = await Promise.all([
    q('SELECT m.*, t.name AS tier, t.benefits FROM members m LEFT JOIN tiers t ON t.id = m.tier_id WHERE m.id = $1', [id]),
    q('SELECT id, name, min_spend FROM tiers ORDER BY min_spend ASC, sort_order ASC'),
    getSettings(),
  ]);
  const m = rows[0];
  if (!m) notFound();
  const card = cardData(m, tiers);
  const qr = await memberQrSvg(card.memberNo);
  const event = String(s.welcome_heading || '').trim();

  return (
    <main className="tk-page">
      <AutoPrint />
      <article className="ticket">
        <img className="tk-logo" src="/brand/bgd-logo-mono.png" alt="Branded Gallery Dept." />
        <Band />
        <p className="tk-welcome">Welcome, {card.firstName}.</p>

        <div className="tk-numbox">
          <p className="tk-label">Member no.</p>
          <p className="tk-no">{card.memberNo}</p>
          <p className="tk-name">{card.fullName}</p>
        </div>

        <p className="tk-stamps">
          <span>{card.tier || 'Member'}</span>
          {card.founding && <span>Founding</span>}
        </p>

        <div className="tk-rows">
          <p><b>Joined</b><i /><span>{dateOnly(m.created_at)}</span></p>
          <p><b>Mobile</b><i /><span>{maskPhone(m.phone)}</span></p>
          {card.visit === undefined && card.spend > 0 && <p><b>Spent so far</b><i /><span>{rs(card.spend)}</span></p>}
          <p><b>Points</b><i /><span>{pts(card.points)} (Rs {pts(Math.max(card.points, 0))})</span></p>
        </div>

        <p className="tk-head">Your trajectory</p>
        <Trajectory ladder={card.ladder} rank={card.rank} />
        <p className="tk-next">{card.next ? `${rs(card.next.toGo)} to ${card.next.name}` : 'Top tier reached'}</p>
        {card.founding && <p className="tk-small">Founding member: never below {card.tier}.</p>}

        {card.benefits.length > 0 && (
          <>
            <p className="tk-head">What {card.tier} brings</p>
            <ul className="tk-list">
              {card.benefits.map((b) => <li key={b}><LaunchArcText text={b} /></li>)}
            </ul>
          </>
        )}

        <div className="tk-qr">
          <span className="c tl" /><span className="c tr" /><span className="c bl" /><span className="c br" />
          <div dangerouslySetInnerHTML={{ __html: qr }} />
        </div>
        <p className="tk-scan">Scan me at the counter</p>

        {event && (
          <div className="tk-event">
            <p className="tk-small">See you at</p>
            <p className="tk-event-name launch-arc-face">{event.toUpperCase()}</p>
            {s.event_line && <p className="tk-event-date launch-arc-face">{s.event_line.toLowerCase()}</p>}
          </div>
        )}

        <Hatch />
        <p className="tk-sign">Worth the drive.</p>
        <p className="tk-where">Branded Gallery Dept. / A1 Highway, Nittambuwa</p>
        <p className="tk-printed">Printed {dateTime(new Date())}</p>
      </article>
    </main>
  );
}
