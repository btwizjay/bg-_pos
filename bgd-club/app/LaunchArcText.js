// Sets the words "Launch Arc" in the event typeface wherever they appear in running text.
// Lowercase, because Major Mono Display draws its lowercase as the light letters.
export default function LaunchArcText({ text }) {
  const parts = String(text ?? '').split(/(launch arc)/i);
  return parts.map((p, i) => (i % 2 ? <span key={i} className="launch-arc">{p.toLowerCase()}</span> : p));
}
