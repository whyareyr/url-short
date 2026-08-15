'use strict';
const router = require('express').Router();
const config = require('../config');
const asyncHandler = require('../utils/asyncHandler');
const rateLimiter = require('../middleware/rateLimiter');
const urlController = require('../controllers/url.controller');

router.get(
  '/:shortCode',
  rateLimiter({ prefix: 'redirect', max: config.rateLimit.maxReads }),
  asyncHandler(urlController.redirect)
);

module.exports = router;
