'use strict';
const pino = require('pino');
const config = require('../config');

module.exports = pino({
  level: config.logLevel,
  base: { service: 'url-shortener' },
  timestamp: pino.stdTimeFunctions.isoTime,
  redact: {
    paths: ['req.headers.authorization', 'password', '*.password'],
    censor: '[redacted]',
  },
});
