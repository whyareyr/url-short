'use strict';
const urlService = require('../services/url.service');
const { shortenSchema, updateSchema, shortCodeSchema } = require('../validators/url.validator');
const { enqueueClick } = require('../jobs/clickQueue');
const { hashIp } = require('../utils/crypto');
const metrics = require('../metrics');
const { NotFoundError } = require('../utils/errors');

function parseShortCode(raw) {
  const result = shortCodeSchema.safeParse(raw);
  if (!result.success) throw new NotFoundError('Short link not found');
  return result.data;
}

async function create(req, res) {
  const input = shortenSchema.parse(req.body);
  const result = await urlService.createShortUrl(input);
  res.status(201).json({ data: result });
}

async function redirect(req, res) {
  const shortCode = parseShortCode(req.params.shortCode);
  const { originalUrl } = await urlService.resolveUrl(shortCode);
  metrics.redirects.inc();

  void enqueueClick({
    shortCode,
    referrer: (req.get('referer') || '').slice(0, 512) || null,
    userAgent: (req.get('user-agent') || '').slice(0, 512) || null,
    ipHash: hashIp(req.ip),
    ts: Date.now(),
  });

  res.redirect(302, originalUrl);
}

async function update(req, res) {
  const shortCode = parseShortCode(req.params.shortCode);
  const input = updateSchema.parse(req.body);
  const result = await urlService.updateUrl(shortCode, input);
  res.json({ data: result });
}

async function remove(req, res) {
  const shortCode = parseShortCode(req.params.shortCode);
  await urlService.deleteUrl(shortCode);
  res.status(204).send();
}

async function analytics(req, res) {
  const shortCode = parseShortCode(req.params.shortCode);
  const result = await urlService.getAnalytics(shortCode);
  res.json({ data: result });
}

module.exports = { create, redirect, update, remove, analytics };
