'use strict';
jest.mock('../../src/repositories/url.repository', () => ({
  create: jest.fn(),
  findByCode: jest.fn(),
  updateByCode: jest.fn(),
  deleteByCode: jest.fn(),
  recordClick: jest.fn(),
  getRecentClicks: jest.fn(),
  getClicksPerDay: jest.fn(),
}));
jest.mock('../../src/cache/urlCache', () => ({
  getCachedUrl: jest.fn(),
  setCachedUrl: jest.fn().mockResolvedValue(undefined),
  setNegative: jest.fn().mockResolvedValue(undefined),
  invalidate: jest.fn().mockResolvedValue(undefined),
}));

const repo = require('../../src/repositories/url.repository');
const urlCache = require('../../src/cache/urlCache');
const service = require('../../src/services/url.service');
const {
  ConflictError,
  NotFoundError,
  GoneError,
  ServiceUnavailableError,
} = require('../../src/utils/errors');

const makeRecord = (data) => ({
  id: 1n,
  clickCount: 0n,
  isCustomAlias: false,
  expiresAt: null,
  createdAt: new Date('2026-01-01T00:00:00Z'),
  updatedAt: new Date('2026-01-01T00:00:00Z'),
  ...data,
});

beforeEach(() => {
  jest.clearAllMocks();
  urlCache.getCachedUrl.mockResolvedValue({ status: 'miss' });
});

describe('createShortUrl', () => {
  test('creates a URL with a generated 7-char base62 code', async () => {
    repo.create.mockImplementation(async (data) => makeRecord(data));
    const result = await service.createShortUrl({ url: 'https://example.com' });
    expect(result.shortCode).toMatch(/^[0-9A-Za-z]{7}$/);
    expect(result.shortUrl).toBe(`http://sho.rt/${result.shortCode}`);
    expect(repo.create).toHaveBeenCalledTimes(1);
  });

  test('retries with a new code on collision (P2002)', async () => {
    repo.create
      .mockRejectedValueOnce({ code: 'P2002' })
      .mockImplementation(async (data) => makeRecord(data));
    const result = await service.createShortUrl({ url: 'https://example.com' });
    expect(repo.create).toHaveBeenCalledTimes(2);
    const [first, second] = repo.create.mock.calls.map((c) => c[0].shortCode);
    expect(first).not.toBe(second);
    expect(result.shortCode).toBe(second);
  });

  test('gives up after max attempts', async () => {
    repo.create.mockRejectedValue({ code: 'P2002' });
    await expect(service.createShortUrl({ url: 'https://example.com' })).rejects.toThrow(
      ServiceUnavailableError
    );
    expect(repo.create).toHaveBeenCalledTimes(5);
  });

  test('throws ConflictError when custom alias is taken (no retry)', async () => {
    repo.create.mockRejectedValue({ code: 'P2002' });
    await expect(
      service.createShortUrl({ url: 'https://example.com', customAlias: 'taken1' })
    ).rejects.toThrow(ConflictError);
    expect(repo.create).toHaveBeenCalledTimes(1);
  });
});

describe('resolveUrl', () => {
  test('serves from cache on hit without touching the database', async () => {
    urlCache.getCachedUrl.mockResolvedValue({
      status: 'hit',
      entry: { id: '1', u: 'https://example.com/target', e: null },
    });
    const result = await service.resolveUrl('abc1234');
    expect(result.originalUrl).toBe('https://example.com/target');
    expect(repo.findByCode).not.toHaveBeenCalled();
  });

  test('negative cache hit throws NotFoundError without a DB query', async () => {
    urlCache.getCachedUrl.mockResolvedValue({ status: 'negative' });
    await expect(service.resolveUrl('nope123')).rejects.toThrow(NotFoundError);
    expect(repo.findByCode).not.toHaveBeenCalled();
  });

  test('cache miss falls through to DB and populates the cache', async () => {
    repo.findByCode.mockResolvedValue(
      makeRecord({ shortCode: 'abc1234', originalUrl: 'https://example.com/x' })
    );
    const result = await service.resolveUrl('abc1234');
    expect(result.originalUrl).toBe('https://example.com/x');
    expect(urlCache.setCachedUrl).toHaveBeenCalledWith(
      'abc1234',
      expect.objectContaining({ u: 'https://example.com/x' }),
      expect.any(Number)
    );
  });

  test('unknown code sets negative cache and throws NotFoundError', async () => {
    repo.findByCode.mockResolvedValue(null);
    await expect(service.resolveUrl('ghost12')).rejects.toThrow(NotFoundError);
    expect(urlCache.setNegative).toHaveBeenCalledWith('ghost12');
  });

  test('expired record throws GoneError', async () => {
    repo.findByCode.mockResolvedValue(
      makeRecord({
        shortCode: 'old1234',
        originalUrl: 'https://example.com',
        expiresAt: new Date(Date.now() - 1000),
      })
    );
    await expect(service.resolveUrl('old1234')).rejects.toThrow(GoneError);
  });

  test('expired cache entry is invalidated and throws GoneError', async () => {
    urlCache.getCachedUrl.mockResolvedValue({
      status: 'hit',
      entry: { id: '1', u: 'https://example.com', e: Date.now() - 1000 },
    });
    await expect(service.resolveUrl('old1234')).rejects.toThrow(GoneError);
    expect(urlCache.invalidate).toHaveBeenCalledWith('old1234');
  });
});

describe('deleteUrl / updateUrl', () => {
  test('delete invalidates cache', async () => {
    repo.deleteByCode.mockResolvedValue(makeRecord({ shortCode: 'abc1234', originalUrl: 'x' }));
    await service.deleteUrl('abc1234');
    expect(urlCache.invalidate).toHaveBeenCalledWith('abc1234');
  });

  test('delete of unknown code throws NotFoundError', async () => {
    repo.deleteByCode.mockRejectedValue({ code: 'P2025' });
    await expect(service.deleteUrl('ghost12')).rejects.toThrow(NotFoundError);
  });

  test('update invalidates cache and returns updated record', async () => {
    repo.updateByCode.mockResolvedValue(
      makeRecord({ shortCode: 'abc1234', originalUrl: 'https://example.com/new' })
    );
    const result = await service.updateUrl('abc1234', { url: 'https://example.com/new' });
    expect(result.originalUrl).toBe('https://example.com/new');
    expect(urlCache.invalidate).toHaveBeenCalledWith('abc1234');
  });
});
