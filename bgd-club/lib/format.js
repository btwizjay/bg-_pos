export const TZ = 'Asia/Colombo';

export function memberNo(id) {
  return `BGD-${String(id).padStart(4, '0')}`;
}

export function parseMemberNo(text) {
  const m = /^\s*(?:BGD-?)?0*(\d{1,7})\s*$/i.exec(text || '');
  return m ? Number(m[1]) : null;
}

export function rs(n) {
  return `Rs ${Number(n || 0).toLocaleString('en-LK')}`;
}

export function dateTime(d) {
  if (!d) return '';
  return new Intl.DateTimeFormat('en-GB', { timeZone: TZ, day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(d));
}

export function dateOnly(d) {
  if (!d) return '';
  if (typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d)) {
    const [y, m, day] = d.split('-').map(Number);
    return new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(y, m - 1, day)));
  }
  return new Intl.DateTimeFormat('en-GB', { timeZone: TZ, day: '2-digit', month: 'short', year: 'numeric' }).format(new Date(d));
}

// A date in Sri Lanka as YYYY-MM-DD (today when no date is given).
export function dayLK(d = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date(d));
}

export function todayLK() {
  return dayLK();
}

// Sri Lankan numbers are stored as +947XXXXXXXX; foreign numbers must be entered with a + prefix.
export function normalizePhone(raw) {
  const text = String(raw || '').trim();
  const digits = text.replace(/\D/g, '');
  if (text.startsWith('+') && !text.startsWith('+94')) {
    return digits.length >= 8 && digits.length <= 15 ? `+${digits}` : null;
  }
  let local = digits;
  if (local.startsWith('94')) local = local.slice(2);
  if (local.startsWith('0')) local = local.slice(1);
  return /^7\d{8}$/.test(local) ? `+94${local}` : null;
}

// A WhatsApp chat link for a stored number (+94771234567 becomes https://wa.me/94771234567).
export function waLink(p) {
  const digits = String(p || '').replace(/\D/g, '');
  return digits ? `https://wa.me/${digits}` : null;
}

// "1,250" for a points figure.
export function pts(n) {
  return Number(n || 0).toLocaleString('en-LK');
}

// Fills {name} placeholders in SMS wording, for example {first_name} or {points}. Unknown ones stay as typed.
export function fillTemplate(template, values) {
  return String(template || '').replace(/\{(\w+)\}/g, (all, key) => (key in values ? String(values[key] ?? '') : all)).trim();
}

// Plain English text fits 160 characters in one SMS. Sinhala, Tamil or emoji switch the whole message
// to Unicode, which fits 70 (67 per part once it is split), so it is charged as more SMS.
export function smsParts(text) {
  const s = String(text || '');
  const unicode = /[^\x20-\x7E\n\r]/.test(s);
  const [one, many] = unicode ? [70, 67] : [160, 153];
  return { unicode, parts: s.length <= one ? 1 : Math.ceil(s.length / many) };
}

export function displayPhone(p) {
  if (!p) return '';
  const m = /^\+94(\d{2})(\d{3})(\d{4})$/.exec(p);
  return m ? `0${m[1]} ${m[2]} ${m[3]}` : p;
}

// "14 Oct, in 3 days" for a member row that carries days_to_birthday.
export function birthdayLabel(m) {
  const day = dateOnly(m.birthday).split(' ').slice(0, 2).join(' ');
  if (m.days_to_birthday === 0) return `${day}, today`;
  if (m.days_to_birthday === 1) return `${day}, tomorrow`;
  return `${day}, in ${m.days_to_birthday} days`;
}
