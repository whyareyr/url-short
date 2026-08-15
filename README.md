# Distributed URL Shortener

A production-grade URL shortener built with **Node.js, Express, PostgreSQL, Prisma, Redis, and BullMQ** — designed as a distributed system: every app instance is stateless, so it scales horizontally behind a load balancer.

## Features

- **Shorten API** with Base62 codes (7 chars = 3.5 trillion combinations), custom aliases, and optional expiry
- **Fast redirects** via Redis cache-aside (+ negative caching for unknown codes)
- **Atomic collision handling** — DB unique constraint + retry loop, safe across N instances
- **Async click analytics** — redirects enqueue to BullMQ; a separate worker writes to Postgres
- **Distributed rate limiting** — Redis sliding-window (sorted sets), shared across instances, fails open
- **Idempotent writes** — `Idempotency-Key` header replays stored responses
- **JWT-protected admin APIs** (update / delete links)
- **Observability** — Prometheus metrics (latency histograms, cache hit ratio, collisions), structured Pino logs with request IDs, health endpoint with dependency checks
- **Operational hygiene** — graceful shutdown, Zod-validated env config, Helmet, input validation with SSRF/open-redirect guards, Docker + Compose

## Quickstart

```bash
docker compose up --build
```

That starts Postgres, Redis, the API (migrations run automatically), and the click worker.

```bash
# Shorten a URL
curl -X POST http://localhost:3000/api/v1/shorten \
  -H 'Content-Type: application/json' \
  -d '{"url": "https://en.wikipedia.org/wiki/URL_shortening"}'

# Follow the redirect
curl -i http://localhost:3000/<shortCode>

# Analytics
curl http://localhost:3000/api/v1/analytics/<shortCode>

# Admin login -> JWT
curl -X POST http://localhost:3000/api/v1/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"username": "admin", "password": "dev-password-123"}'

# Delete a link (admin)
curl -X DELETE http://localhost:3000/api/v1/url/<shortCode> \
  -H "Authorization: Bearer <token>"
```

### Local development (without Docker for the app)

```bash
cp .env.example .env          # then edit secrets
docker compose up postgres redis -d
npm install
npx prisma migrate deploy
npm run dev                   # API
npm run worker                # click worker (separate terminal)
```

## API Reference

| Method | Path | Auth | Description |
|---|---|---|---|
| POST | `/api/v1/shorten` | – | Create short URL. Body: `url`, `customAlias?`, `expiry?`. Supports `Idempotency-Key` header |
| GET | `/:shortCode` | – | 302 redirect to the original URL |
| GET | `/api/v1/analytics/:shortCode` | – | Click count, clicks/day (7d), recent clicks |
| PATCH | `/api/v1/url/:shortCode` | JWT | Update `url` and/or `expiry` (null clears expiry) |
| DELETE | `/api/v1/url/:shortCode` | JWT | Delete a short URL |
| POST | `/api/v1/auth/login` | – | Exchange admin credentials for a JWT |
| GET | `/api/v1/health` | – | Dependency health (Postgres, Redis) |
| GET | `/api/v1/metrics` | – | Prometheus metrics |

Error responses are consistent: `{ "error": { "code", "message", "requestId", "details?" } }` with proper status codes (400 validation, 401, 404, 409 conflict, 410 expired, 429 rate limited, 503).

## Environment Variables

See `.env.example` for the full list. Highlights:

| Variable | Default | Notes |
|---|---|---|
| `DATABASE_URL` | – | Required. Postgres connection string |
| `REDIS_URL` | `redis://localhost:6379` | Cache, rate limits, queue |
| `JWT_SECRET` | – | Required, ≥32 chars |
| `ADMIN_PASSWORD` | – | Required, ≥12 chars |
| `SHORT_CODE_LENGTH` | `7` | 62^7 ≈ 3.5T codes |
| `CACHE_TTL_SECONDS` | `3600` | Redirect cache TTL (jittered) |
| `RATE_LIMIT_MAX_READS` | `300` | Per IP per window |
| `RATE_LIMIT_MAX_WRITES` | `30` | Per IP per window |

Startup fails fast with a readable error if config is invalid (Zod validation in `src/config`).

## Testing

```bash
npm test                  # unit tests (no infra needed)
npm run test:integration  # full API flow; needs postgres+redis running
```

## Project Structure

```
src/
  config/         Zod-validated environment config
  app.js          Express wiring (middleware order matters — see docs)
  server.js       Startup + graceful shutdown
  routes/         v1 API routes + root redirect route
  controllers/    Thin HTTP layer: parse, call service, respond
  services/       Business logic (create/resolve/update/delete/analytics)
  repositories/   All Prisma/database access
  cache/          Redis client factory + URL cache (cache-aside, negative caching)
  middleware/     Rate limiter, idempotency, auth, error handler, http logger
  jobs/           BullMQ click queue + standalone worker process
  metrics/        Prometheus registry, histograms, counters
  validators/     Zod schemas incl. SSRF/open-redirect URL guards
  utils/          base62, error classes, crypto helpers, asyncHandler
prisma/           Schema + committed SQL migrations
tests/            Unit (mocked) + integration (real infra) suites
docs/             Course lessons + deep-dive design docs
```

## Documentation

The `docs/` folder is a mini systems-design course built around this codebase:

- **[Lessons.md](docs/Lessons.md)** — the full 15-lesson course
- [Architecture.md](docs/Architecture.md) · [Postgres.md](docs/Postgres.md) · [Redis.md](docs/Redis.md) · [Caching.md](docs/Caching.md) · [RateLimiting.md](docs/RateLimiting.md) · [Scaling.md](docs/Scaling.md) · [Deployment.md](docs/Deployment.md) · [Tradeoffs.md](docs/Tradeoffs.md) · [InterviewNotes.md](docs/InterviewNotes.md)
