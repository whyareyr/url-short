'use strict';
const client = require('prom-client');

const register = new client.Registry();
client.collectDefaultMetrics({ register });

const httpRequestDuration = new client.Histogram({
  name: 'http_request_duration_seconds',
  help: 'HTTP request latency in seconds',
  labelNames: ['method', 'route', 'status_code'],
  buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5],
  registers: [register],
});

const counter = (name, help) =>
  new client.Counter({ name, help, registers: [register] });

const cacheHits = counter('cache_hits_total', 'URL cache hits (including negative hits)');
const cacheMisses = counter('cache_misses_total', 'URL cache misses');
const redirects = counter('redirects_total', 'Successful redirects served');
const shortCodeCollisions = counter('short_code_collisions_total', 'Generated code collisions');
const rateLimited = counter('rate_limited_total', 'Requests rejected by the rate limiter');
const clickEventsEnqueued = counter('click_events_enqueued_total', 'Click events queued');
const clickEventsDropped = counter('click_events_dropped_total', 'Click events dropped (queue unavailable)');

function metricsMiddleware(req, res, next) {
  const end = httpRequestDuration.startTimer();
  res.on('finish', () => {
    const route = req.route ? `${req.baseUrl || ''}${req.route.path}` : 'unmatched';
    end({ method: req.method, route, status_code: res.statusCode });
  });
  next();
}

module.exports = {
  register,
  metricsMiddleware,
  cacheHits,
  cacheMisses,
  redirects,
  shortCodeCollisions,
  rateLimited,
  clickEventsEnqueued,
  clickEventsDropped,
};
