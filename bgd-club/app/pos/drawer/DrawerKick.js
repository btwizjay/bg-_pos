'use client';

import { useEffect } from 'react';

// Prints once, then closes. The guard on window means a reload or a second render never prints again.
export default function DrawerKick() {
  useEffect(() => {
    if (window.__bgdDrawerPrinted) return undefined;
    window.__bgdDrawerPrinted = true;
    const done = () => setTimeout(() => window.close(), 300);
    window.addEventListener('afterprint', done, { once: true });
    const t = setTimeout(() => window.print(), 150);
    return () => clearTimeout(t);
  }, []);
  return (
    <main className="drawer-kick">
      <p className="drawer-kick-screen">Opening the cash drawer…<br /><small>If it stays shut, see Settings, Card machines, for the printer setting.</small></p>
      <p className="drawer-kick-print">Drawer opened</p>
    </main>
  );
}
