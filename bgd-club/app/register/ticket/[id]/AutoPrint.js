'use client';

import { useEffect } from 'react';

// Opens the print dialog as soon as the ticket (fonts and logo included) is ready, and closes the ticket
// window after printing when the console opened it. The small bar is for reprinting; it never prints.
export default function AutoPrint() {
  useEffect(() => {
    let done = false;
    const images = [...document.images].map((img) => (img.complete ? null : new Promise((r) => { img.onload = r; img.onerror = r; })));
    Promise.all([document.fonts?.ready, ...images]).then(() => {
      if (done) return;
      window.print();
    });
    const after = () => { if (window.opener) window.close(); };
    window.addEventListener('afterprint', after);
    return () => { done = true; window.removeEventListener('afterprint', after); };
  }, []);

  return (
    <div className="tk-tools">
      <button type="button" onClick={() => window.print()}>Print again</button>
      <button type="button" onClick={() => window.close()}>Close</button>
    </div>
  );
}
