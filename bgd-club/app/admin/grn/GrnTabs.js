'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

const TABS = [
  ['/admin/grn', 'Goods received'],
  ['/admin/suppliers', 'Suppliers'],
];

// Buying is a hub like Settings: goods received notes, and the suppliers they come from.
export default function GrnTabs() {
  const path = usePathname();
  return (
    <nav className="set-tabs" aria-label="Buying">
      <span className="set-tabs-title">Buying</span>
      {TABS.map(([href, label]) => {
        const on = path.startsWith(href);
        return <Link key={href} href={href} className={on ? 'on' : ''} aria-current={on ? 'page' : undefined}>{label}</Link>;
      })}
    </nav>
  );
}
