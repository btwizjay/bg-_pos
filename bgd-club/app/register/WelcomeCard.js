import LaunchArcText from '../LaunchArcText';
import DecodeText from './DecodeText';
import { rs, pts } from '@/lib/format';

// The welcome after joining: the member card, what the tier brings, the trajectory to the next tier and how
// membership works. Used by the cashier's welcome page and the customer screen, so both always match.
// `card` is plain data from cardData() in lib/members.js.
//
// Each tier has its own tone on the card: the first tier Stone, the middle tiers Limestone, the tier below
// the top Signal Red, the top tier Antique Brass. Founding members also get a brass foil edge.
function tierTone(rank, count) {
  if (rank < 0 || count === 0) return 'stone';
  if (count > 1 && rank === count - 1) return 'brass';
  if (count > 2 && rank === count - 2) return 'red';
  return rank === 0 ? 'stone' : 'limestone';
}

// Staggered entrance: `d` is the delay in seconds (see .wc-in and .glitch in globals.css).
const at = (d) => ({ style: { '--d': `${d}s` } });

// The opening lines, kept short. A returning member (card.visit set) is welcomed back instead of welcomed in:
// card.visit = { amount, refund, tierUp, earned } after a bill, or {} when they are only being looked up.
function opening(card) {
  const v = card.visit;
  if (!v) {
    return {
      eyebrow: 'Membership confirmed',
      title: `Welcome, ${card.firstName}.`,
      lede: card.founding ? `Founding member. You never drop below ${card.tier || 'your tier'}.` : `Membership starts today${card.tier ? ` at ${card.tier}` : ''}.`,
    };
  }
  let lede = card.tier ? `Your ${card.tier} membership.` : 'Your membership.';
  if (v.amount && v.refund) lede = `Refund of ${rs(v.amount)} recorded.`;
  else if (v.amount && v.tierUp) lede = `You have reached ${card.tier}.`;
  else if (v.amount) lede = 'Thank you for your visit.';
  return { eyebrow: v.tierUp ? 'New tier' : 'Welcome back', title: `Good to see you, ${card.firstName}.`, lede };
}

export default function WelcomeCard({ card }) {
  const tone = tierTone(card.rank, card.ladder.length);
  const { eyebrow, title, lede } = opening(card);
  const lastRank = Math.max(card.ladder.length - 1, 1);
  const tierUp = Boolean(card.visit?.tierUp);
  const bill = card.visit?.amount ? card.visit : null;

  return (
    <div className="wc">
      <header className="wc-head">
        <p className="wc-eyebrow"><span className="glitch" data-text={eyebrow} {...at(0.15)}>{eyebrow}</span></p>
        <h1 className="wc-title"><span className="glitch" data-text={title} {...at(0.4)}>{title}</span></h1>
        <p className="wc-lede wc-in" {...at(0.95)}>{lede}</p>
      </header>

      <div className="wc-grid">
        <div className={`mcard tone-${tone}${card.founding ? ' founding' : ''}${tierUp ? ' tier-up' : ''}`}>
          <div className="mcard-top">
            <img src="/brand/bgd-mark-dark.png" alt="" className="mcard-mark" />
            <span className="mcard-tier">{tierUp && <b className="mcard-new">New</b>}{card.tier || 'Member'}</span>
          </div>
          <div className="mcard-no"><DecodeText text={card.memberNo} delay={1150} /></div>
          <div className="mcard-name">{card.fullName}</div>
          <div className="mcard-foot">
            <span className="mcard-status">{card.founding ? 'Founding member' : `Member since ${card.since}`}</span>
            <span>Worth the drive.</span>
          </div>
        </div>

        <div className="wc-info">
          {/* The figures at a glance: this bill (after a purchase or refund), spend so far, and the gap to the next tier. */}
          <dl className={`wc-figures tone-${tone} wc-in`} {...at(1.6)}>
            {bill && <div><dt>{bill.refund ? 'Refund' : 'This bill'}</dt><dd>{rs(bill.amount)}</dd></div>}
            {bill && bill.earned > 0 && <div><dt>Points earned</dt><dd>+{pts(bill.earned)}</dd></div>}
            {card.visit && <div><dt>Points</dt><dd>{pts(card.points)}</dd></div>}
            {card.visit && <div><dt>Spent so far</dt><dd>{rs(card.spend)}</dd></div>}
            <div className="next">
              {card.next ? <><dt>To {card.next.name}</dt><dd>{rs(card.next.toGo)}</dd></> : <><dt>Tier</dt><dd>Top tier</dd></>}
            </div>
          </dl>

          {card.ladder.length > 1 && (
            <ol className={`wc-arc tone-${tone} wc-in`} style={{ '--d': '1.9s', '--fill': Math.max(card.rank, 0) / lastRank }}>
              {card.ladder.map((t, i) => (
                <li key={t.name} className={i < card.rank ? 'passed' : i === card.rank ? 'here' : ''}>
                  <i />
                  <span>{t.name}</span>
                </li>
              ))}
            </ol>
          )}

          {card.benefits.length > 0 && (
            <section className="wc-section wc-in" {...at(2.2)}>
              <h2>What {card.tier} brings</h2>
              <ul className="wc-benefits">
                {card.benefits.map((b, i) => <li key={b} className="wc-in" {...at(2.3 + i * 0.1)}><LaunchArcText text={b} /></li>)}
              </ul>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
