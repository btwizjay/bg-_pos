'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

const TABS = [
  ['/admin/sales', 'Bills'],
  ['/admin/sales/skus', 'SKU report'],
  ['/admin/sales/shifts', 'Shifts'],
];

// Sales is a hub like Settings: bills and returns, and the cashiers' shifts with their drawer counts.
export default function SalesTabs() {
  const path = usePathname();
  const on = (href) => (href === '/admin/sales' ? path === href || /^\/admin\/sales\/\d+/.test(path) : path.startsWith(href));
  return (
    <nav className="set-tabs" aria-label="Sales">
      <span className="set-tabs-title">Sales</span>
      {TABS.map(([href, label]) => <Link key={href} href={href} className={on(href) ? 'on' : ''} aria-current={on(href) ? 'page' : undefined}>{label}</Link>)}
    </nav>
  );
}
