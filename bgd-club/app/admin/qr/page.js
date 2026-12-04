import { requireUser } from '@/lib/auth';
import { joinUrl, qrSvg } from '@/lib/qr';
import SettingsTabs from '../SettingsTabs';

export default async function QrPage() {
  const user = await requireUser();
  const [dark, inv] = await Promise.all([qrSvg(), qrSvg({ inverted: true })]);
  const url = joinUrl();
  const local = /localhost|127\.0\.0\.1/.test(url);
  return (
    <>
      {user.role === 'OWNER' && <SettingsTabs />}
      <div className="page-head"><div><h1>QR code</h1><p>Print this code on every member tag. When a signed-in cashier scans it, the registration form opens. Anyone else sees a short note asking them to speak to the cashier.</p></div></div>
      {local && <div className="warn">The QR code currently points to <b>{url}</b>. Set SITE_URL to your live domain before sending anything to the printer.</div>}
      <div className="grid2">
        <div className="card">
          <h2>Standard (recommended for print)</h2>
          <div className="qr-box" dangerouslySetInnerHTML={{ __html: dark }} />
          <p className="small muted">Dark code on a white panel scans reliably on every phone. On a black tag, print it inside a small white square.</p>
          <div className="actions">
            <a className="btn" href="/admin/qr/download?format=svg">Download SVG (printer)</a>
            <a className="btn ghost" href="/admin/qr/download?format=png">Download PNG</a>
          </div>
        </div>
        <div className="card">
          <h2>Inverted (white on black)</h2>
          <div className="qr-box inv" dangerouslySetInnerHTML={{ __html: inv }} />
          <p className="small muted">Matches the black tag, but some older phones struggle with inverted codes. Test with several phones before printing.</p>
          <div className="actions">
            <a className="btn" href="/admin/qr/download?format=svg&inverted=1">Download SVG</a>
            <a className="btn ghost" href="/admin/qr/download?format=png&inverted=1">Download PNG</a>
          </div>
        </div>
      </div>
      <div className="card">
        <h2>Link</h2>
        <p className="num" style={{ margin: 0 }}>{url}</p>
      </div>
    </>
  );
}
