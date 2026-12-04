import TagBackground from './TagBackground';

// The Launch Arc screen: red Scanner, glitching logo, LAUNCH ARC, the date and one line.
// Used by the tag page (/join) and as the resting state of the customer screen (/display).
// The event name is set in capitals (the solid Major Mono Display letters) and the date in lowercase (the thin ones).
// children: shown under the poster (the tag page puts the join form there).
// compact: a smaller poster on one line, so the join form sits in the middle of a phone screen.
export default function LaunchArcHero({ heading, eventLine, message, children, compact = false }) {
  // Words on separate lines: shown as one line on wide screens and stacked on phones (see .tag-title in globals.css).
  const title = String(heading || 'Launch Arc').toUpperCase().trim().split(/\s+/).join('\n');
  const date = eventLine ? eventLine.toLowerCase() : '';
  // Each line glitches in on load, one after another. data-text feeds the split colour layers in globals.css.
  const glitch = (delay) => ({ className: 'glitch', style: { '--d': `${delay}s` } });

  return (
    <main className={compact ? 'tag tag-compact' : 'tag'}>
      <TagBackground />
      {/* Filters for the logo's glitch layers: keep only the bright parts of the logo, recoloured. */}
      <svg className="glitch-defs" aria-hidden="true">
        <filter id="glitch-red"><feColorMatrix type="matrix" values="0 0 0 0 .965  0 0 0 0 .02  0 0 0 0 .016  .33 .33 .33 0 0" /></filter>
        <filter id="glitch-plaster"><feColorMatrix type="matrix" values="0 0 0 0 .937  0 0 0 0 .914  0 0 0 0 .882  .33 .33 .33 0 0" /></filter>
      </svg>
      {/* A poster: the store, large, presents its event. */}
      <div className="tag-center">
        <span className="tag-logo glitch-logo" style={{ '--d': '0.1s' }}>
          <img src="/brand/bgd-logo-dark.png" alt="Branded Gallery Dept." />
          <img src="/brand/bgd-logo-dark.png" alt="" aria-hidden="true" className="glitch-logo-a" />
          <img src="/brand/bgd-logo-dark.png" alt="" aria-hidden="true" className="glitch-logo-b" />
        </span>
        <p className="tag-presents" aria-hidden="true"><span>presents</span></p>
        <h1 className="tag-title launch-arc-face"><span {...glitch(0.75)} data-text={title}>{title}</span></h1>
        {date && <p className="tag-date launch-arc-face"><span {...glitch(1.25)} data-text={date}>{date}</span></p>}
        {message && (
          <>
            <span className="tag-rule" aria-hidden="true" />
            <p className="tag-line"><span {...glitch(1.7)} data-text={message}>{message}</span></p>
          </>
        )}
        {children}
      </div>
    </main>
  );
}
