'use strict';
const { register } = require('../metrics');

async function metricsHandler(req, res) {
  res.set('Content-Type', register.contentType);
  res.send(await register.metrics());
}

module.exports = { metricsHandler };
