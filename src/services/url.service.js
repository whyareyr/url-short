'use strict';
const config = require('../config');
const logger = require('../logger');
const repo = require('../repositories/url.repository');
const urlCache = require('../cache/urlCache');
const metrics = require('../metrics');
const { randomCode } = require('../utils/base62');
const {
  ConflictError,
  NotFoundError,
  GoneError,
  ServiceUnavailableError,
} = require('../utils/errors');

function toPublic(record) {
  return {
    shortCode: record.shortCode,
    shortUrl: `${config.baseUrl}/${record.shortCode}`,
    originalUrl: record.originalUrl,
    isCustomAlias: record.isCustomAlias,
    clickCount: Number(record.clickCount),
    expiresAt: record.expiresAt ? record.expiresAt.toISOString() : null,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

function cacheEntry(record) {
  return {
    id: record.id.toString(),
    u: record.originalUrl,
    e: record.expiresAt ? record.expiresAt.getTime() : null,
  };
}

function ttlFor(expiresAt) {
  const base = config.cache.ttlSeconds;
  if (!expiresAt) return base;
  const remaining = Math.floor((expiresAt.getTime() - Date.now()) / 1000);
  return Math.max(1, Math.min(base, remaining));
}

function isUniqueViolation(err) {
  return err && err.code === 'P2002';
}
function isNotFound(err) {
  return err && err.code === 'P2025';
}

async function createShortUrl({ url, customAlias, expiry }) {
  if (customAlias) {
    try {
      const record = await repo.create({
        shortCode: customAlias,
        originalUrl: url,
        isCustomAlias: true,
        expiresAt: expiry ?? null,
      });
      void urlCache.setCachedUrl(record.shortCode, cacheEntry(record), ttlFor(record.expiresAt));
      return toPublic(record);
    } catch (err) {
      if (isUniqueViolation(err)) throw new ConflictError('Custom alias is already taken');
      throw err;
    }
  }

  for (let attempt = 1; attempt <= config.shortCode.maxAttempts; attempt++) {
    const code = randomCode(config.shortCode.length);
    try {
      const record = await repo.create({
        shortCode: code,
        originalUrl: url,
        isCustomAlias: false,
        expiresAt: expiry ?? null,
      });
      void urlCache.setCachedUrl(record.shortCode, cacheEntry(record), ttlFor(record.expiresAt));
      return toPublic(record);
    } catch (err) {
      if (isUniqueViolation(err)) {
        metrics.shortCodeCollisions.inc();
        logger.warn({ attempt, code }, 'short code collision, retrying');
        continue;
      }
      throw err;
    }
  }
  throw new ServiceUnavailableError('Could not allocate a unique short code, please retry');
}

async function resolveUrl(shortCode) {
  const cached = await urlCache.getCachedUrl(shortCode);

  if (cached.status === 'hit') {
    metrics.cacheHits.inc();
    const entry = cached.entry;
    if (entry.e && entry.e <= Date.now()) {
      void urlCache.invalidate(shortCode);
      throw new GoneError('This link has expired');
    }
    return { originalUrl: entry.u, urlId: entry.id };
  }

  if (cached.status === 'negative') {
    metrics.cacheHits.inc();
    throw new NotFoundError('Short link not found');
  }

  metrics.cacheMisses.inc();
  const record = await repo.findByCode(shortCode);
  if (!record) {
    void urlCache.setNegative(shortCode);
    throw new NotFoundError('Short link not found');
  }
  if (record.expiresAt && record.expiresAt.getTime() <= Date.now()) {
    throw new GoneError('This link has expired');
  }
  void urlCache.setCachedUrl(shortCode, cacheEntry(record), ttlFor(record.expiresAt));
  return { originalUrl: record.originalUrl, urlId: record.id.toString() };
}

async function updateUrl(shortCode, { url, expiry }) {
  const data = {};
  if (url !== undefined) data.originalUrl = url;
  if (expiry !== undefined) data.expiresAt = expiry;
  try {
    const record = await repo.updateByCode(shortCode, data);
    await urlCache.invalidate(shortCode);
    return toPublic(record);
  } catch (err) {
    if (isNotFound(err)) throw new NotFoundError('Short link not found');
    throw err;
  }
}

async function deleteUrl(shortCode) {
  try {
    await repo.deleteByCode(shortCode);
    await urlCache.invalidate(shortCode);
  } catch (err) {
    if (isNotFound(err)) throw new NotFoundError('Short link not found');
    throw err;
  }
}

async function getAnalytics(shortCode) {
  const record = await repo.findByCode(shortCode);
  if (!record) throw new NotFoundError('Short link not found');

  const [recentClicks, clicksPerDay] = await Promise.all([
    repo.getRecentClicks(record.id),
    repo.getClicksPerDay(record.id),
  ]);

  return {
    ...toPublic(record),
    analytics: {
      totalClicks: Number(record.clickCount),
      clicksPerDay: clicksPerDay.map((row) => ({
        day: row.day.toISOString().slice(0, 10),
        clicks: row.clicks,
      })),
      recentClicks: recentClicks.map((c) => ({
        occurredAt: c.occurredAt.toISOString(),
        referrer: c.referrer,
        userAgent: c.userAgent,
      })),
    },
  };
}

module.exports = { createShortUrl, resolveUrl, updateUrl, deleteUrl, getAnalytics, toPublic };
