import Link from 'next/link';

// The frame for the till's other screens (returns, shift): the same top bar as the till, one task below.
export default function PosShell({ title, userName, children }) {
  return (
    <main className="pos pos-page">
      <header className="pos-top">
        <Link href="/admin" className="pos-logo" aria-label="Back to the console"><img src="/brand/bgd-logo-dark.png" alt="Branded Gallery Dept." /></Link>
        <span className="pos-title">{title}</span>
        <nav className="pos-links">
          <Link href="/pos">Till</Link>
          <Link href="/pos/returns">Returns</Link>
          <Link href="/pos/shift">Shift</Link>
          <Link href="/admin">Console</Link>
        </nav>
        <span className="pos-who">{userName}</span>
      </header>
      <section className="pos-body">{children}</section>
    </main>
  );
}
