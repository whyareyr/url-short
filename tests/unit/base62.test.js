'use strict';
const { encode, decode, randomCode, ALPHABET } = require('../../src/utils/base62');

describe('base62', () => {
  test('encodes known values', () => {
    expect(encode(0)).toBe('0');
    expect(encode(61)).toBe('Z');
    expect(encode(62)).toBe('10');
    expect(encode(3843)).toBe('ZZ');
  });

  test('encode and decode are inverses', () => {
    for (const n of [0n, 1n, 61n, 62n, 123456789n, 2n ** 53n]) {
      expect(decode(encode(n))).toBe(n);
    }
  });

  test('randomCode produces the requested length from the alphabet', () => {
    const code = randomCode(7);
    expect(code).toHaveLength(7);
    for (const ch of code) expect(ALPHABET.includes(ch)).toBe(true);
  });

  test('randomCode has high entropy (no obvious repeats)', () => {
    const seen = new Set();
    for (let i = 0; i < 1000; i++) seen.add(randomCode(7));
    expect(seen.size).toBeGreaterThan(995);
  });
});
