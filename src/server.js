'use strict';
const config = require('./config');
const logger = require('./logger');
const app = require('./app');
const prisma = require('./db/prisma');
const { redis } = require('./cache/redis');
const { closeQueue } = require('./jobs/clickQueue');

const SHUTDOWN_TIMEOUT_MS = 10_000;

async function start() {
  await prisma.$connect();
  logger.info('postgres connected');

  try {
    await redis.connect();
  } catch (err) {
    logger.warn({ err: err.message }, 'redis unavailable at startup, continuing degraded');
  }

  const server = app.listen(config.port, () =>
    logger.info({ port: config.port, env: config.nodeEnv }, 'server listening')
  );
  server.keepAliveTimeout = 65_000;
  server.headersTimeout = 66_000;

  let shuttingDown = false;
  async function shutdown(signal) {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ signal }, 'graceful shutdown initiated');

    const force = setTimeout(() => {
      logger.error('shutdown timed out, forcing exit');
      process.exit(1);
    }, SHUTDOWN_TIMEOUT_MS);
    force.unref();

    server.close(async () => {
      try {
        await closeQueue();
        await redis.quit().catch(() => {});
        await prisma.$disconnect();
        logger.info('shutdown complete');
        process.exit(0);
      } catch (err) {
        logger.error({ err }, 'error during shutdown');
        process.exit(1);
      }
    });
  }

  ['SIGTERM', 'SIGINT'].forEach((s) => process.on(s, () => shutdown(s)));
  process.on('unhandledRejection', (reason) =>
    logger.error({ reason }, 'unhandled promise rejection')
  );
  process.on('uncaughtException', (err) => {
    logger.fatal({ err }, 'uncaught exception, exiting');
    process.exit(1);
  });
}

start().catch((err) => {
  logger.fatal({ err }, 'failed to start server');
  process.exit(1);
});
