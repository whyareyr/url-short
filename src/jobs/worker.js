'use strict';
const { Worker } = require('bullmq');
const config = require('../config');
const logger = require('../logger');
const prisma = require('../db/prisma');
const repo = require('../repositories/url.repository');
const { createRedisClient } = require('../cache/redis');
const { QUEUE_NAME } = require('./clickQueue');

const worker = new Worker(
  QUEUE_NAME,
  async (job) => {
    const { shortCode, referrer, userAgent, ipHash, ts } = job.data;
    const url = await repo.findByCode(shortCode);
    if (!url) {
      logger.warn({ shortCode }, 'click for unknown short code, skipping');
      return;
    }
    await repo.recordClick({
      urlId: url.id,
      referrer: referrer || null,
      userAgent: userAgent || null,
      ipHash: ipHash || null,
      occurredAt: ts ? new Date(ts) : new Date(),
    });
  },
  {
    connection: createRedisClient({ maxRetriesPerRequest: null, lazyConnect: false, enableOfflineQueue: true }),
    concurrency: 10,
  }
);

worker.on('completed', (job) => logger.debug({ jobId: job.id }, 'click recorded'));
worker.on('failed', (job, err) =>
  logger.error({ jobId: job && job.id, err: err.message }, 'click job failed')
);

logger.info({ queue: QUEUE_NAME, env: config.nodeEnv }, 'click worker started');

async function shutdown(signal) {
  logger.info({ signal }, 'worker shutting down');
  try {
    await worker.close();
    await prisma.$disconnect();
    process.exit(0);
  } catch (err) {
    logger.error({ err }, 'worker shutdown error');
    process.exit(1);
  }
}
['SIGTERM', 'SIGINT'].forEach((s) => process.on(s, () => shutdown(s)));
