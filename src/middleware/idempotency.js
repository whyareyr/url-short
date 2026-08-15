'use strict';
const { redis } = require('../cache/redis');
const config = require('../config');
const logger = require('../logger');
const { BadRequestError, ConflictError } = require('../utils/errors');

module.exports = function idempotency() {
  return async function idempotencyMiddleware(req, res, next) {
    const idemKey = req.get('idempotency-key');
    if (!idemKey) return next();
    if (!/^[\w-]{8,128}$/.test(idemKey)) {
      return next(new BadRequestError('Idempotency-Key must be 8-128 word characters'));
    }

    const storeKey = `idem:${idemKey}`;
    const lockKey = `idem:lock:${idemKey}`;
    try {
      const cached = await redis.get(storeKey);
      if (cached) {
        const { status, body } = JSON.parse(cached);
        res.setHeader('Idempotency-Replayed', 'true');
        return res.status(status).json(body);
      }

      const locked = await redis.set(lockKey, '1', 'EX', 30, 'NX');
      if (!locked) {
        return next(
          new ConflictError('A request with this Idempotency-Key is already in progress')
        );
      }

      const originalJson = res.json.bind(res);
      res.json = (body) => {
        if (res.statusCode < 500) {
          redis
            .set(storeKey, JSON.stringify({ status: res.statusCode, body }), 'EX', config.idempotencyTtlSeconds)
            .catch(() => {});
        }
        redis.del(lockKey).catch(() => {});
        return originalJson(body);
      };
      return next();
    } catch (err) {
      logger.warn({ err: err.message }, 'idempotency store unavailable, failing open');
      return next();
    }
  };
};
