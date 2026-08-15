'use strict';
const crypto = require('crypto');
const { redis } = require('../cache/redis');
const config = require('../config');
const logger = require('../logger');
const metrics = require('../metrics');
const { TooManyRequestsError } = require('../utils/errors');

function rateLimiter({ prefix, max, windowMs = config.rateLimit.windowMs }) {
  return async function rateLimit(req, res, next) {
    const key = `rl:${prefix}:${req.ip}`;
    const now = Date.now();
    try {
      const results = await redis
        .multi()
        .zremrangebyscore(key, 0, now - windowMs)
        .zcard(key)
        .exec();
      const count = results[1][1];

      if (count >= max) {
        metrics.rateLimited.inc();
        res.setHeader('Retry-After', Math.ceil(windowMs / 1000));
        res.setHeader('X-RateLimit-Limit', max);
        res.setHeader('X-RateLimit-Remaining', 0);
        return next(new TooManyRequestsError());
      }

      await redis
        .multi()
        .zadd(key, now, `${now}:${crypto.randomUUID()}`)
        .pexpire(key, windowMs)
        .exec();

      res.setHeader('X-RateLimit-Limit', max);
      res.setHeader('X-RateLimit-Remaining', Math.max(0, max - count - 1));
      return next();
    } catch (err) {
      logger.warn({ err: err.message }, 'rate limiter unavailable, failing open');
      return next();
    }
  };
}

module.exports = rateLimiter;
