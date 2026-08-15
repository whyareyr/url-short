'use strict';
const crypto = require('crypto');
const config = require('../config');

function safeCompare(a, b) {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}

function hashIp(ip) {
  if (!ip) return null;
  return crypto
    .createHash('sha256')
    .update(`${config.ipHashSalt}:${ip}`)
    .digest('hex');
}

module.exports = { safeCompare, hashIp };
