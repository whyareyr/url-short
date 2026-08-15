'use strict';
const jwt = require('jsonwebtoken');
const config = require('../config');

const ISSUER = 'url-shortener';

function signAdminToken() {
  return jwt.sign({ role: 'admin' }, config.jwt.secret, {
    subject: 'admin',
    issuer: ISSUER,
    expiresIn: config.jwt.expiresIn,
  });
}

function verifyToken(token) {
  return jwt.verify(token, config.jwt.secret, { issuer: ISSUER });
}

module.exports = { signAdminToken, verifyToken };
