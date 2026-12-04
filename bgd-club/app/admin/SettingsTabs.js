'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

// Settings is a hub for the owner's set-up and review pages. Each keeps its own address; these tabs sit at
// the top of all of them.
const TABS = [
  ['/admin/settings', 'General'],
  ['/admin/tiers', 'Tiers'],
  ['/admin/users', 'Team'],
  ['/admin/payments', 'Card machines'],
  ['/admin/qr', 'QR code'],
  ['/admin/activity', 'Activity'],
];

export default function SettingsTabs() {
  const path = usePathname();
  return (
    <nav className="set-tabs" aria-label="Settings">
      <span className="set-tabs-title">Settings</span>
      {TABS.map(([href, label]) => (
        <Link key={href} href={href} className={path.startsWith(href) ? 'on' : ''} aria-current={path.startsWith(href) ? 'page' : undefined}>{label}</Link>
      ))}
    </nav>
  );
}
