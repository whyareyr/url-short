'use strict';
const { z } = require('zod');
const config = require('../config');

const RESERVED_ALIASES = new Set([
  'api', 'health', 'metrics', 'admin', 'login', 'auth',
  'docs', 'static', 'assets', 'favicon', 'robots',
]);

const PRIVATE_IPV4 = [
  /^127\./, /^10\./, /^192\.168\./, /^169\.254\./,
  /^172\.(1[6-9]|2[0-9]|3[01])\./,
];

function isSafeHttpUrl(value) {
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;

  const host = parsed.hostname.toLowerCase();
  if (host === config.baseHostname) return false;
  if (host === 'localhost' || host === '::1' || host === '0.0.0.0') return false;
  if (host.endsWith('.local') || host.endsWith('.internal')) return false;
  if (PRIVATE_IPV4.some((re) => re.test(host))) return false;
  return true;
}

const urlField = z
  .string()
  .min(1)
  .max(2048, 'URL must be at most 2048 characters')
  .refine(isSafeHttpUrl, {
    message: 'URL must be a public http(s) URL and must not point at this service',
  });

const aliasField = z
  .string()
  .regex(/^[0-9A-Za-z_-]{4,16}$/, 'Alias must be 4-16 characters: letters, digits, _ or -')
  .refine((a) => !RESERVED_ALIASES.has(a.toLowerCase()), {
    message: 'This alias is reserved',
  });

const futureDate = z.coerce
  .date()
  .refine((d) => !Number.isNaN(d.getTime()) && d.getTime() > Date.now(), {
    message: 'expiry must be a valid timestamp in the future',
  });

const shortenSchema = z
  .object({
    url: urlField,
    customAlias: aliasField.optional(),
    expiry: futureDate.optional(),
  })
  .strict();

const updateSchema = z
  .object({
    url: urlField.optional(),
    expiry: z.union([z.null(), futureDate]).optional(),
  })
  .strict()
  .refine((obj) => Object.keys(obj).length > 0, {
    message: 'Provide at least one field to update (url, expiry)',
  });

const shortCodeSchema = z.string().regex(/^[0-9A-Za-z_-]{4,16}$/);

const loginSchema = z
  .object({
    username: z.string().min(1),
    password: z.string().min(1),
  })
  .strict();

module.exports = { shortenSchema, updateSchema, shortCodeSchema, loginSchema, isSafeHttpUrl };
