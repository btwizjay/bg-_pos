'use client';

import { useEffect, useState } from 'react';

const DIGITS = '0123456789';

// The member number arrives like a transmission: its digits cycle, then settle one by one from the left.
// Letters and the hyphen stay put. The real number is what renders first, so nothing is wrong without script.
export default function DecodeText({ text, delay = 900, duration = 1100 }) {
  const [shown, setShown] = useState(text);

  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return undefined;
    const chars = [...text];
    const digitAt = chars.map((c) => /\d/.test(c));
    const count = digitAt.filter(Boolean).length || 1;
    let raf = 0;
    let start = 0;
    const scramble = (settled) => {
      let seen = 0;
      return chars.map((c, i) => {
        if (!digitAt[i]) return c;
        seen += 1;
        return seen <= settled ? c : DIGITS[Math.floor(Math.random() * 10)];
      }).join('');
    };
    setShown(scramble(0));
    const tick = (t) => {
      if (!start) start = t;
      const elapsed = t - start - delay;
      if (elapsed < 0) { setShown(scramble(0)); raf = requestAnimationFrame(tick); return; }
      const settled = Math.floor((elapsed / duration) * count);
      if (settled >= count) { setShown(text); return; }
      setShown(scramble(settled));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [text, delay, duration]);

  return <span aria-label={text}>{shown}</span>;
}
