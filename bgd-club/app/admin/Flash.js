export default function Flash({ ok, err }) {
  if (err) return <div className="flash err" role="alert">{err}</div>;
  if (ok) return <div className="flash" role="status">{ok}</div>;
  return null;
}
