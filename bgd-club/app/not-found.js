import Link from 'next/link';
export default function NotFound() {
  return (
    <main className="public"><div className="public-inner">
      <img className="public-logo" src="/brand/bgd-logo-dark.png" alt="Branded Gallery Dept." />
      <h1>Page not found.</h1>
      <p className="lede">The page you were looking for is not here.</p>
      <Link href="/join" className="pbtn" style={{ display: 'block', textAlign: 'center', textDecoration: 'none' }}>Go to the home page</Link>
    </div></main>
  );
}
