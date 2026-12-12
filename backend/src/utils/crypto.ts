import crypto from 'node:crypto';

export const sha256 = (value: string) => crypto.createHash('sha256').update(value).digest('hex');

export const randomToken = (bytes = 48) => crypto.randomBytes(bytes).toString('base64url');

/** API key for a GPS device. Only its SHA-256 hash is stored in the database. */
export function generateDeviceApiKey() {
  const key = `tgps_${randomToken(32)}`;
  return { key, hash: sha256(key), prefix: key.slice(0, 12) };
}

/** Constant-time string comparison. */
export function safeEqual(a: string, b: string) {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}
