'use strict';
const prisma = require('../db/prisma');
const { redis } = require('../cache/redis');

async function health(req, res) {
  const checks = {};
  let dbHealthy = true;

  const dbStart = Date.now();
  try {
    await prisma.$queryRaw`SELECT 1`;
    checks.postgres = { status: 'up', latencyMs: Date.now() - dbStart };
  } catch {
    checks.postgres = { status: 'down' };
    dbHealthy = false;
  }

  const redisStart = Date.now();
  try {
    await redis.ping();
    checks.redis = { status: 'up', latencyMs: Date.now() - redisStart };
  } catch {
    checks.redis = { status: 'down' };
  }

  const status = !dbHealthy ? 'unhealthy' : checks.redis.status === 'up' ? 'ok' : 'degraded';
  res.status(dbHealthy ? 200 : 503).json({
    status,
    uptimeSeconds: Math.round(process.uptime()),
    checks,
  });
}

module.exports = { health };
