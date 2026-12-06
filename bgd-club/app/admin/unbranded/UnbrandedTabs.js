'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

const TABS = [
  ['/admin/unbranded', 'Styles'],
  ['/admin/unbranded/intake', 'Stock intake'],
  ['/pos/labels/queue', 'Labels to print'],
  ['/admin/unbranded/stock', 'Stock report'],
  ['/admin/unbranded/categories', 'Categories'],
];

export default function UnbrandedTabs() {
  const path = usePathname();
  const on = (href) => (href === '/admin/unbranded' ? path === href : path.startsWith(href));
  return (
    <nav className="set-tabs" aria-label="Unbranded">
      <span className="set-tabs-title">Unbranded</span>
      {TABS.map(([href, label]) => <Link key={href} href={href} className={on(href) ? 'on' : ''} aria-current={on(href) ? 'page' : undefined}>{label}</Link>)}
    </nav>
  );
}
