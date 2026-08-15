'use strict';
const Redis = require('ioredis');
const config = require('../config');
const logger = require('../logger');

function createRedisClient(overrides = {}) {
  const client = new Redis(config.redisUrl, {
    lazyConnect: true,
    enableOfflineQueue: false,
    maxRetriesPerRequest: 1,
    retryStrategy: (times) => Math.min(times * 200, 5000),
    ...overrides,
  });
  client.on('error', (err) => logger.warn({ err: err.message }, 'redis error'));
  client.on('reconnecting', () => logger.debug('redis reconnecting'));
  client.on('ready', () => logger.info('redis ready'));
  return client;
}

const redis = createRedisClient();

module.exports = { redis, createRedisClient };
