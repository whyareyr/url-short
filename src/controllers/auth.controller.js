'use strict';
const config = require('../config');
const { loginSchema } = require('../validators/url.validator');
const { safeCompare } = require('../utils/crypto');
const { signAdminToken } = require('../auth/jwt');
const { UnauthorizedError } = require('../utils/errors');

async function login(req, res) {
  const { username, password } = loginSchema.parse(req.body);

  const userOk = safeCompare(username, config.admin.user);
  const passOk = safeCompare(password, config.admin.password);
  if (!userOk || !passOk) throw new UnauthorizedError('Invalid credentials');

  res.json({ data: { token: signAdminToken(), expiresIn: config.jwt.expiresIn } });
}

module.exports = { login };
