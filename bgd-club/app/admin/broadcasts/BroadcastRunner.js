'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { pts } from '@/lib/format';
import { sendBatchAction } from './actions';

// Sends a broadcast batch by batch while this page is open, and shows the progress. Closing the page pauses
// it; opening it again carries on. At night (21:00 to 08:00) it waits and tries again every few minutes.
export default function BroadcastRunner({ id, initial }) {
  const router = useRouter();
  const [p, setP] = useState(initial);
  const [note, setNote] = useState('');
  useEffect(() => {
    let alive = true;
    let timer;
    const step = async () => {
      try {
        const r = await sendBatchAction(id);
        if (!alive) return;
        setP(r);
        if (r.error) { setNote(r.error); return; }
        if (r.done) { router.refresh(); return; }
        if (r.paused) { setNote(r.paused); timer = setTimeout(step, 5 * 60 * 1000); return; }
        setNote('');
        timer = setTimeout(step, 300);
      } catch {
        if (!alive) return;
        setNote('Lost the connection for a moment. Trying again.');
        timer = setTimeout(step, 10000);
      }
    };
    step();
    return () => { alive = false; clearTimeout(timer); };
  }, [id, router]);

  const total = p.queued + p.sending + p.sent + p.failed + p.unconfirmed;
  const handled = total - p.queued - p.sending;
  return (
    <div role="status" aria-live="polite">
      <div style={{ height: 8, background: 'var(--limestone)', margin: '4px 0 10px' }}>
        <div style={{ height: '100%', width: `${total ? (handled / total) * 100 : 0}%`, background: 'var(--black)', transition: 'width .3s' }} />
      </div>
      <p className="small" style={{ margin: 0 }}>
        <b>Sending: {pts(handled)} of {pts(total)}.</b> Keep this page open until it finishes. Closing it pauses the broadcast; open it again to carry on.
      </p>
      {note && <p className="small muted" style={{ margin: '6px 0 0' }}>{note}</p>}
    </div>
  );
}
