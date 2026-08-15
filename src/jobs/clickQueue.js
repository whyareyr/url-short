'use strict';
const { Queue } = require('bullmq');
const { createRedisClient } = require('../cache/redis');
const logger = require('../logger');
const metrics = require('../metrics');

const QUEUE_NAME = 'click-events';
let queue = null;

function getQueue() {
  if (!queue) {
    queue = new Queue(QUEUE_NAME, {
      connection: createRedisClient({
        maxRetriesPerRequest: null,
        lazyConnect: false,
        enableOfflineQueue: false,
      }),
      defaultJobOptions: {
        attempts: 3,
        backoff: { type: 'exponential', delay: 1000 },
        removeOnComplete: 1000,
        removeOnFail: 5000,
      },
    });
    queue.on('error', (err) => logger.warn({ err: err.message }, 'click queue error'));
  }
  return queue;
}

async function enqueueClick(payload) {
  try {
    await getQueue().add('click', payload);
    metrics.clickEventsEnqueued.inc();
  } catch (err) {
    metrics.clickEventsDropped.inc();
    logger.warn({ err: err.message }, 'click event dropped (queue unavailable)');
  }
}

async function closeQueue() {
  if (queue) {
    await queue.close();
    queue = null;
  }
}

module.exports = { QUEUE_NAME, enqueueClick, closeQueue };
