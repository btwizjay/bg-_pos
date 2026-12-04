'use client';

import { useState } from 'react';

// Copies a member's invitation link, to send it by WhatsApp or from their member page.
export default function CopyLink({ url }) {
  const [done, setDone] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setDone(true);
      setTimeout(() => setDone(false), 1800);
    } catch {
      window.prompt('Copy the invitation link', url);
    }
  };
  return <button type="button" className="btn ghost small" onClick={copy} aria-live="polite">{done ? 'Copied' : 'Copy link'}</button>;
}
