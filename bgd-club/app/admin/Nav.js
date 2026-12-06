'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

// The sidebar keeps only what the counter uses every day. Set-up and review pages (tiers, team, QR code,
// activity) live under Settings as tabs (see SettingsTabs.js); My account is the name in the footer.
const SETTINGS_PAGES = ['/admin/settings', '/admin/tiers', '/admin/users', '/admin/qr', '/admin/activity'];

export default function Nav({ owner, manager }) {
  const path = usePathname();
  const items = [
    ['/pos', 'Point of sale'],
    ['/register', 'Register a member'],
    ['/visit', 'Returning member'],
    ['/admin', 'Dashboard'],
    ['/admin/members', 'Members'],
    // Everyone: staff run the guest list at the door. Creating events and sending invitations is owner only.
    ['/admin/events', 'Events'],
    // Everyone sees stock and takes in deliveries; owners add products and set prices.
    ['/admin/products', 'Products'],
  ];
  // Managers: the unbranded collection (styles, stock intake, labels) and the day's SKU report for closing;
  // owners reach the SKU report under Sales.
  if (manager) items.push(['/admin/unbranded', 'Unbranded']);
  if (manager && !owner) items.push(['/admin/sales/skus', 'SKU report']);
  const ownerItems = [
    ['/admin/sales', 'Sales'],
    // Goods received notes and suppliers.
    ['/admin/grn', 'Buying'],
    ['/admin/broadcasts', 'Broadcasts'],
    ['/admin/purchases', 'Purchases'],
    ['/admin/settings', 'Settings'],
  ];
  const isOn = (href) => {
    if (href === '/admin') return path === '/admin';
    // The Counter is a member-by-member view, so it sits under Members.
    if (href === '/admin/members') return path.startsWith('/admin/members') || path.startsWith('/admin/counter');
    if (href === '/admin/settings') return SETTINGS_PAGES.some((p) => path.startsWith(p));
    if (href === '/admin/grn') return path.startsWith('/admin/grn') || path.startsWith('/admin/suppliers');
    return path.startsWith(href);
  };
  return (
    <>
      {items.map(([href, label]) => <Link key={href} href={href} className={isOn(href) ? 'on' : ''}>{label}</Link>)}
      {owner && <div className="sep" />}
      {owner && ownerItems.map(([href, label]) => <Link key={href} href={href} className={isOn(href) ? 'on' : ''}>{label}</Link>)}
    </>
  );
}
