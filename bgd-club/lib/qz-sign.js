import { createSign } from 'node:crypto';

// Signs QZ Tray's requests with the shop's private key, so QZ Tray on the till computer (which trusts the shop's
// certificate, scripts/qz/override.crt) runs them without asking. The key lives only in the server's
// environment, as QZ_PRIVATE_KEY_B64 (the PEM file, base64 encoded).
export function qzReady() {
  return Boolean(process.env.QZ_PRIVATE_KEY_B64);
}

export function signForQz(toSign) {
  const pem = Buffer.from(process.env.QZ_PRIVATE_KEY_B64 || '', 'base64').toString('utf8');
  if (!pem.includes('PRIVATE KEY')) throw new Error('QZ_PRIVATE_KEY_B64 is not set.');
  return createSign('RSA-SHA512').update(String(toSign)).sign(pem, 'base64');
}
