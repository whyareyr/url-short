'use strict';
const { shortenSchema, updateSchema } = require('../../src/validators/url.validator');

describe('shortenSchema', () => {
  test('accepts a valid public https URL', () => {
    const parsed = shortenSchema.parse({ url: 'https://example.com/some/page?q=1' });
    expect(parsed.url).toBe('https://example.com/some/page?q=1');
  });

  test('accepts a custom alias and future expiry', () => {
    const future = new Date(Date.now() + 86_400_000).toISOString();
    const parsed = shortenSchema.parse({
      url: 'https://example.com',
      customAlias: 'my-link_1',
      expiry: future,
    });
    expect(parsed.customAlias).toBe('my-link_1');
    expect(parsed.expiry).toBeInstanceOf(Date);
  });

  test.each([
    ['ftp://example.com/file', 'non-http protocol'],
    ['javascript:alert(1)', 'javascript scheme'],
    ['http://localhost:8080/x', 'localhost'],
    ['http://127.0.0.1/x', 'loopback IP'],
    ['http://192.168.1.10/x', 'private IP'],
    ['http://sho.rt/abc', 'own hostname (redirect loop)'],
    ['not a url', 'garbage'],
  ])('rejects %s (%s)', (url) => {
    expect(() => shortenSchema.parse({ url })).toThrow();
  });

  test('rejects invalid aliases', () => {
    for (const customAlias of ['ab', 'has space', 'way-too-long-alias-here', 'api', 'health']) {
      expect(() =>
        shortenSchema.parse({ url: 'https://example.com', customAlias })
      ).toThrow();
    }
  });

  test('rejects past expiry', () => {
    expect(() =>
      shortenSchema.parse({ url: 'https://example.com', expiry: '2000-01-01T00:00:00Z' })
    ).toThrow();
  });

  test('rejects unknown fields (strict)', () => {
    expect(() =>
      shortenSchema.parse({ url: 'https://example.com', hacker: true })
    ).toThrow();
  });
});

describe('updateSchema', () => {
  test('requires at least one field', () => {
    expect(() => updateSchema.parse({})).toThrow();
  });

  test('allows clearing expiry with null', () => {
    const parsed = updateSchema.parse({ expiry: null });
    expect(parsed.expiry).toBeNull();
  });
});
