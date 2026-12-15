import { it, expect } from 'vitest';
import { matchStep, totp, newSecret } from './totp.js';
const secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
it('confere os seis dígitos finais dos vetores SHA-1 da RFC 6238', () => {
  for (const [seconds, expected] of [
    [59, '287082'],
    [1111111109, '081804'],
    [1111111111, '050471'],
    [1234567890, '005924'],
    [2000000000, '279037'],
    [20000000000, '353130'],
  ] as const) {
    expect(totp(secret, Math.floor(seconds / 30))).toBe(expected);
  }
  expect(newSecret()).toMatch(/^[A-Z2-7]{32}$/);
});
it('limita o desvio e rejeita o passo já consumido', () => {
  expect(matchStep(secret, '287082', -1, 60000)).toBe(1);
  expect(matchStep(secret, '287082', 1, 60000)).toBeNull();
  expect(matchStep(secret, '287082', -1, 90000)).toBeNull();
  expect(matchStep(secret, '28708', -1, 59000)).toBeNull();
});
