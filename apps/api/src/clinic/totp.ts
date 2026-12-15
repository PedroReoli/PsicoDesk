import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export function newSecret() {
  // 160 random bits, encoded without padding in base32.
  return Array.from(randomBytes(32), (byte) => alphabet[byte & 31]).join('');
}

export function totp(secret: string, step: number) {
  if (!/^[A-Z2-7]{32}$/.test(secret)) throw new Error('Invalid OTP key');
  const key = Buffer.alloc(20);
  let bits = 0,
    buffer = 0,
    index = 0;
  for (const c of secret) {
    buffer = (buffer << 5) | alphabet.indexOf(c);
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      key[index++] = (buffer >>> bits) & 255;
    }
  }
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = createHmac('sha1', key).update(counter).digest();
  const truncated = mac.readUInt32BE(mac[19]! & 15) & 0x7fffffff;
  return String(truncated % 1000000).padStart(6, '0');
}

export function matchStep(secret: string, code: string, last: number, now = Date.now()) {
  if (!/^[0-9]{6}$/.test(code)) return null;
  const current = Math.floor(now / 30000);
  let accepted: number | null = null;
  for (const step of [current - 1, current, current + 1]) {
    if (
      step >= 0 &&
      timingSafeEqual(Buffer.from(code), Buffer.from(totp(secret, step))) &&
      step > last
    )
      accepted = step;
  }
  return accepted;
}
