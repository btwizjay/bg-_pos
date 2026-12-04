'use client';

import { useEffect } from 'react';

export default function DrawerKick() {
  useEffect(() => {
    const done = () => setTimeout(() => window.close(), 300);
    window.addEventListener('afterprint', done);
    const t = setTimeout(() => window.print(), 150);
    return () => { clearTimeout(t); window.removeEventListener('afterprint', done); };
  }, []);
  return (
    <main className="drawer-kick">
      <p className="drawer-kick-screen">Opening the cash drawer…<br /><small>If it stays shut, see Settings, Card machines, for the printer setting.</small></p>
      <p className="drawer-kick-print">.</p>
    </main>
  );
}
