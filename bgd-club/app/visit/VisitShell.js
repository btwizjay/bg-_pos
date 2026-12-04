import Link from 'next/link';
import CustomerScreenControls from '../register/CustomerScreenControls';

export const VISIT_STEPS = [
  { no: '01', title: 'Find the member', note: 'Scan the ticket or type a number' },
  { no: '02', title: 'Record the bill', note: 'Purchase or refund' },
  { no: '03', title: 'All done', note: 'Card, ticket, WhatsApp' },
];

// The returning member screen, laid out like registration: steps on a dark sidebar, one task on the right.
export default function VisitShell({ step, userName, children }) {
  return (
    <main className="reg visit">
      <aside className="reg-side">
        <Link href="/admin" className="reg-logo" aria-label="Back to the console"><img src="/brand/bgd-logo-dark.png" alt="Branded Gallery Dept." /></Link>
        <p className="visit-mode">Returning member</p>
        <ol className="reg-steps">
          {VISIT_STEPS.map((s, i) => (
            <li key={s.no} className={i + 1 === step ? 'on' : i + 1 < step ? 'done' : ''}>
              <span className="reg-no">{s.no}</span>
              <span><b>{s.title}</b><small>{s.note}</small></span>
            </li>
          ))}
        </ol>
        <CustomerScreenControls variant="reg" />
        <div className="reg-side-foot">
          <span>{userName}</span>
          <Link href="/admin">Back to the console</Link>
        </div>
      </aside>
      <section className="reg-main">
        <div className="reg-count">Step {VISIT_STEPS[step - 1].no} of 03</div>
        {children}
      </section>
    </main>
  );
}
