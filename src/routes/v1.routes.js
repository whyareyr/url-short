'use strict';
const router = require('express').Router();
const config = require('../config');
const asyncHandler = require('../utils/asyncHandler');
const rateLimiter = require('../middleware/rateLimiter');
const idempotency = require('../middleware/idempotency');
const { requireAdmin } = require('../middleware/auth');
const urlController = require('../controllers/url.controller');
const authController = require('../controllers/auth.controller');
const { health } = require('../controllers/health.controller');
const { metricsHandler } = require('../controllers/metrics.controller');

router.get('/health', asyncHandler(health));
router.get('/metrics', asyncHandler(metricsHandler));

router.use(rateLimiter({ prefix: 'api', max: config.rateLimit.maxReads }));

router.post(
  '/shorten',
  rateLimiter({ prefix: 'write', max: config.rateLimit.maxWrites }),
  idempotency(),
  asyncHandler(urlController.create)
);

router.post(
  '/auth/login',
  rateLimiter({ prefix: 'auth', max: 10 }),
  asyncHandler(authController.login)
);

router.get('/analytics/:shortCode', asyncHandler(urlController.analytics));
router.patch('/url/:shortCode', requireAdmin, asyncHandler(urlController.update));
router.delete('/url/:shortCode', requireAdmin, asyncHandler(urlController.remove));

module.exports = router;
