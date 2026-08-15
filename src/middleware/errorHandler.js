'use strict';
const { ZodError } = require('zod');
const { AppError, NotFoundError } = require('../utils/errors');
const logger = require('../logger');

function notFoundHandler(req, res, next) {
  next(new NotFoundError(`Route ${req.method} ${req.path} not found`));
}

function errorHandler(err, req, res, next) {
  const log = req.log || logger;
  const requestId = req.id;

  if (err instanceof ZodError) {
    return res.status(400).json({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Request validation failed',
        details: err.issues.map((i) => ({
          path: i.path.join('.') || '(root)',
          message: i.message,
        })),
        requestId,
      },
    });
  }

  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({
      error: { code: 'INVALID_JSON', message: 'Request body is not valid JSON', requestId },
    });
  }

  if (err instanceof AppError) {
    log[err.statusCode >= 500 ? 'error' : 'warn']({ code: err.code }, err.message);
    return res.status(err.statusCode).json({
      error: { code: err.code, message: err.message, requestId },
    });
  }

  log.error({ err }, 'unhandled error');
  return res.status(500).json({
    error: { code: 'INTERNAL_ERROR', message: 'Something went wrong', requestId },
  });
}

module.exports = { notFoundHandler, errorHandler };
