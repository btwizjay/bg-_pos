// Sends SMS through Text.lk (https://text.lk/docs/send-sms/). Server only: the API key never reaches the browser.
const ENDPOINT = 'https://app.text.lk/api/v3/sms/send';

export function smsReady() {
  return Boolean(process.env.TEXTLK_API_KEY && process.env.TEXTLK_SENDER_ID);
}

// Only Sri Lankan mobiles (+947XXXXXXXX). Overseas SMS is charged differently, so those numbers are skipped.
export function smsNumber(phone) {
  return /^\+947\d{8}$/.test(phone || '') ? phone.slice(1) : null;
}

// Returns { ok: true, ref } or { ok: false, error, unsure }. unsure means Text.lk never answered, so the
// message may still have gone out. Never throws.
export async function sendSms(phone, message) {
  if (!smsReady()) return { ok: false, error: 'Text.lk is not connected. Set TEXTLK_API_KEY and TEXTLK_SENDER_ID.' };
  const recipient = smsNumber(phone);
  if (!recipient) return { ok: false, error: 'Not a Sri Lankan mobile number.' };
  try {
    const res = await fetch(ENDPOINT, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.TEXTLK_API_KEY}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({ recipient, sender_id: process.env.TEXTLK_SENDER_ID, type: 'plain', message }),
      signal: AbortSignal.timeout(15000),
      cache: 'no-store',
    });
    const data = await res.json().catch(() => null);
    if (res.ok && data?.status === 'success') return { ok: true, ref: data.data?.uid ? String(data.data.uid) : null };
    // An accepted request with an unreadable answer may still have been sent.
    if (res.ok && !data) return { ok: false, unsure: true, error: 'Text.lk gave an unreadable answer. Check the Text.lk dashboard.' };
    return { ok: false, error: String(data?.message || `Text.lk answered ${res.status}.`).slice(0, 300) };
  } catch (e) {
    return { ok: false, unsure: true, error: e?.name === 'TimeoutError' ? 'Text.lk did not answer in time. Check the Text.lk dashboard.' : 'Could not reach Text.lk. Check the Text.lk dashboard.' };
  }
}
