'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { markLabelsPrinted } from '../../../admin/unbranded/actions';

// After the labels have come out right: take them off the list.
export default function QueueDone({ ids, count }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  if (!count) return null;
  return (
    <div className="tk-tools label-tools" style={{ paddingTop: 0 }}>
      <button type="button" disabled={busy} onClick={async () => {
        if (!window.confirm(`Did all ${count} labels print correctly? They will be taken off this list.`)) return;
        setBusy(true);
        await markLabelsPrinted(ids);
        router.refresh();
        setBusy(false);
      }}>{busy ? 'Saving' : `Mark these ${count} as printed`}</button>
    </div>
  );
}
