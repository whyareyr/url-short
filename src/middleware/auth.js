'use strict';
const { verifyToken } = require('../auth/jwt');
const { UnauthorizedError } = require('../utils/errors');

function requireAdmin(req, res, next) {
  const header = req.get('authorization') || '';
  if (!header.startsWith('Bearer ')) {
    return next(new UnauthorizedError('Missing Bearer token'));
  }
  try {
    const payload = verifyToken(header.slice(7));
    if (payload.role !== 'admin') {
      return next(new UnauthorizedError('Insufficient permissions'));
    }
    req.user = payload;
    return next();
  } catch {
    return next(new UnauthorizedError('Invalid or expired token'));
  }
}

module.exports = { requireAdmin };
