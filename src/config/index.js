'use strict';
require('dotenv').config();
const { z } = require('zod');

const booleanString = z
  .string()
  .default('true')
  .transform((v) => v === 'true' || v === '1');

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  BASE_URL: z.string().url().default('http://localhost:3000'),

  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  REDIS_URL: z.string().min(1).default('redis://localhost:6379'),

  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
  JWT_EXPIRES_IN: z.string().default('1h'),
  ADMIN_USER: z.string().min(3).default('admin'),
  ADMIN_PASSWORD: z.string().min(12, 'ADMIN_PASSWORD must be at least 12 characters'),
  IP_HASH_SALT: z.string().min(1).default('change-me-ip-salt'),

  SHORT_CODE_LENGTH: z.coerce.number().int().min(4).max(12).default(7),
  CACHE_TTL_SECONDS: z.coerce.number().int().positive().default(3600),
  NEGATIVE_CACHE_TTL_SECONDS: z.coerce.number().int().positive().default(60),
  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(60_000),
  RATE_LIMIT_MAX_READS: z.coerce.number().int().positive().default(300),
  RATE_LIMIT_MAX_WRITES: z.coerce.number().int().positive().default(30),
  IDEMPOTENCY_TTL_SECONDS: z.coerce.number().int().positive().default(86_400),

  CORS_ORIGIN: z.string().default('*'),
  LOG_LEVEL: z
    .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
    .default('info'),
  TRUST_PROXY: booleanString,
});

const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
  console.error('Invalid environment configuration:');
  for (const issue of parsed.success === false ? parsed.error.issues : []) {
    console.error(`  - ${issue.path.join('.') || '(root)'}: ${issue.message}`);
  }
  process.exit(1);
}
const env = parsed.data;

module.exports = Object.freeze({
  nodeEnv: env.NODE_ENV,
  isProduction: env.NODE_ENV === 'production',
  port: env.PORT,
  baseUrl: env.BASE_URL.replace(/\/$/, ''),
  baseHostname: new URL(env.BASE_URL).hostname.toLowerCase(),

  databaseUrl: env.DATABASE_URL,
  redisUrl: env.REDIS_URL,

  jwt: Object.freeze({ secret: env.JWT_SECRET, expiresIn: env.JWT_EXPIRES_IN }),
  admin: Object.freeze({ user: env.ADMIN_USER, password: env.ADMIN_PASSWORD }),
  ipHashSalt: env.IP_HASH_SALT,

  shortCode: Object.freeze({ length: env.SHORT_CODE_LENGTH, maxAttempts: 5 }),
  cache: Object.freeze({
    ttlSeconds: env.CACHE_TTL_SECONDS,
    negativeTtlSeconds: env.NEGATIVE_CACHE_TTL_SECONDS,
  }),
  rateLimit: Object.freeze({
    windowMs: env.RATE_LIMIT_WINDOW_MS,
    maxReads: env.RATE_LIMIT_MAX_READS,
    maxWrites: env.RATE_LIMIT_MAX_WRITES,
  }),
  idempotencyTtlSeconds: env.IDEMPOTENCY_TTL_SECONDS,

  corsOrigin: env.CORS_ORIGIN,
  logLevel: env.LOG_LEVEL,
  trustProxy: env.TRUST_PROXY,
});
