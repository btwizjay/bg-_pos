'use client';

// Prints the member ticket on the counter's receipt printer: opens the ticket in a small window, which
// brings up the print dialog by itself and closes after printing.
export default function PrintTicketButton({ memberId, className = 'welcome-btn', children = 'Print ticket' }) {
  return (
    <button type="button" className={className} onClick={() => window.open(`/register/ticket/${memberId}`, 'bgd-ticket', 'popup,width=420,height=760')}>
      {children}
    </button>
  );
}
