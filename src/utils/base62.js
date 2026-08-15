'use strict';
const crypto = require('crypto');

const ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
const BASE = 62n;

function encode(num) {
  let n = typeof num === 'bigint' ? num : BigInt(num);
  if (n < 0n) throw new RangeError('base62.encode expects a non-negative integer');
  if (n === 0n) return '0';
  let out = '';
  while (n > 0n) {
    out = ALPHABET[Number(n % BASE)] + out;
    n /= BASE;
  }
  return out;
}

function decode(str) {
  let n = 0n;
  for (const ch of str) {
    const idx = ALPHABET.indexOf(ch);
    if (idx === -1) throw new RangeError(`Invalid base62 character: ${ch}`);
    n = n * BASE + BigInt(idx);
  }
  return n;
}

function randomCode(length) {
  let out = '';
  for (let i = 0; i < length; i++) {
    out += ALPHABET[crypto.randomInt(0, 62)];
  }
  return out;
}

module.exports = { ALPHABET, encode, decode, randomCode };
