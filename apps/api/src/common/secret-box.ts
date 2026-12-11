import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

/**
 * Bazada saqlanadigan sirlar (AI kaliti) uchun AES-256-GCM. Shifr kaliti
 * JWT_ACCESS_SECRET'dan olinadi — baza sizib chiqsa ham kalit ochiq
 * ko'rinmaydi. Secret o'zgarsa eski yozuv ochilmaydi (null) — kalitni qayta
 * kiritish kerak bo'ladi.
 */
const PREFIX = 'v1';
const keyOf = (secret: string) => createHash('sha256').update(`eco-balance:settings:${secret}`).digest();

export const isSealed = (value: string) => value.startsWith(`${PREFIX}:`);

export function seal(plain: string, secret: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', keyOf(secret), iv);
  const data = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return [PREFIX, iv.toString('base64'), c.getAuthTag().toString('base64'), data.toString('base64')].join(':');
}

export function open(sealed: string, secret: string): string | null {
  const [v, iv, tag, data] = sealed.split(':');
  if (v !== PREFIX || !iv || !tag || !data) return null;
  try {
    const d = createDecipheriv('aes-256-gcm', keyOf(secret), Buffer.from(iv, 'base64'));
    d.setAuthTag(Buffer.from(tag, 'base64'));
    return Buffer.concat([d.update(Buffer.from(data, 'base64')), d.final()]).toString('utf8');
  } catch {
    return null;
  }
}
