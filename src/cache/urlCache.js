'use strict';
const { redis } = require('./redis');
const config = require('../config');
const logger = require('../logger');

const NEGATIVE_SENTINEL = '__miss__';
const key = (code) => `url:${code}`;

function ttlWithJitter(ttlSeconds) {
  const jitter = Math.floor(Math.random() * ttlSeconds * 0.1);
  return ttlSeconds + jitter;
}

async function getCachedUrl(code) {
  try {
    const raw = await redis.get(key(code));
    if (raw === null) return { status: 'miss' };
    if (raw === NEGATIVE_SENTINEL) return { status: 'negative' };
    return { status: 'hit', entry: JSON.parse(raw) };
  } catch (err) {
    logger.warn({ err: err.message }, 'cache read failed, treating as miss');
    return { status: 'miss' };
  }
}

async function setCachedUrl(code, entry, ttlSeconds = config.cache.ttlSeconds) {
  try {
    await redis.set(key(code), JSON.stringify(entry), 'EX', ttlWithJitter(ttlSeconds));
  } catch (err) {
    logger.warn({ err: err.message }, 'cache write failed');
  }
}

async function setNegative(code) {
  try {
    await redis.set(key(code), NEGATIVE_SENTINEL, 'EX', config.cache.negativeTtlSeconds);
  } catch (err) {
    logger.warn({ err: err.message }, 'negative cache write failed');
  }
}

async function invalidate(code) {
  try {
    await redis.del(key(code));
  } catch (err) {
    logger.warn({ err: err.message }, 'cache invalidation failed');
  }
}

module.exports = { getCachedUrl, setCachedUrl, setNegative, invalidate };
