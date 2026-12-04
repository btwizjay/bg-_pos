'use client';

import { useCustomerScreen } from '../../displayChannel';

// Puts a member's card on the customer screen while this page is open, and says so to the cashier
// (unless `quiet`, where the page has its own status).
export default function ShowCard({ card, quiet = false }) {
  const connected = useCustomerScreen({ view: 'card', card });
  return connected && !quiet ? <span className="welcome-live"><i /> Also on the customer screen</span> : null;
}
