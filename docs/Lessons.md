# The Course: 15 Lessons, One Codebase

Work through these in order. Every lesson maps to real files in this repo — read the lesson, then read the code, then do the exercise.

---

## Lesson 1 — System Design & Capacity Estimation

**Files:** `docs/Architecture.md`

Before writing code, size the problem. Assume 100M new URLs/month ≈ **40 writes/sec**, with a 100:1 read:write ratio → **~4,000 redirects/sec**. Reads dominate, so the entire architecture optimizes the read path: Redis in front of Postgres, and redirects that never block on analytics.

Storage: 100M rows/month × ~500 bytes ≈ 50GB/year — trivially fine for one Postgres instance for years. Code space: Base62 with 7 chars = 62^7 ≈ **3.5 trillion** combinations, so random generation with collision retry is statistically safe.

**Key decision:** 302 (temporary) redirects instead of 301 (permanent). Browsers cache 301s forever, so you'd lose all click analytics and the ability to update/expire links. You trade a tiny bit of latency for control. 

**Exercise:** Redo the math for 1B URLs/month. What breaks first?
**Interview Q:** "Why not just use an auto-increment ID encoded in Base62?" → Sequential codes are enumerable (privacy leak: competitors can count your links) and create write hotspots in some storage engines. Random codes fix both at the cost of collision checks.

---

## Lesson 2 — Project Structure & Layered Architecture

**Files:** `src/app.js`, `src/server.js`, folder layout

The layering rule: **routes → controllers → services → repositories**, and dependencies only point downward. Controllers know HTTP; services know business rules; repositories know Prisma. Nothing else touches the database.

Why: when you swap Prisma for raw SQL, only `repositories/` changes. When you add gRPC, only routes/controllers change. Unit tests mock repositories and test services in isolation (see `tests/unit/url.service.test.js` — no DB needed).

`app.js` (wiring) is separated from `server.js` (lifecycle) so tests can import the Express app without opening a port.

**Common mistake:** business logic in controllers ("fat controllers"). If a controller has an `if` statement about domain rules, move it down.
**Exercise:** Trace a `POST /shorten` request through all four layers and write down what each layer adds.

---

## Lesson 3 — Environment Config as a Contract

**Files:** `src/config/index.js`, `.env.example`

Config is parsed **once**, validated with Zod, frozen, and exported. Every module imports the typed config object — nobody reads `process.env` directly.

The process **exits at boot** if config is invalid (missing `JWT_SECRET`, short `ADMIN_PASSWORD`). Failing fast at startup beats failing mysteriously at 3am when the first request hits an undefined variable.

**Production note:** `TRUST_PROXY` matters — behind a load balancer, `req.ip` is the LB's IP unless Express trusts the `X-Forwarded-For` header. Get this wrong and your rate limiter throttles the load balancer, i.e., everyone.

**Exercise:** Add a `REDIRECT_STATUS` env var (301 or 302, default 302) with validation.

---

## Lesson 4 — Data Modeling in Postgres

**Files:** `prisma/schema.prisma`, `prisma/migrations/`, `docs/Postgres.md`

Two tables: `urls` (the source of truth) and `click_events` (append-only analytics). Key choices:

- `short_code VARCHAR(16) UNIQUE` — the unique **index** is both a constraint and the lookup path for every redirect.
- `BIGINT` ids — never bet against growth on the primary key.
- `click_count` denormalized onto `urls` — the analytics endpoint reads one row instead of `COUNT(*)` over millions.
- Composite index `(url_id, occurred_at)` on clicks — serves "recent clicks for link X" and "clicks per day" without a full scan.
- `TIMESTAMPTZ` everywhere. Naive timestamps cause real outages twice a year.

Migrations are committed SQL, applied with `prisma migrate deploy` on boot — the schema's history is code-reviewed like everything else.

**Interview Q:** "Why not store clicks only as a counter?" → You lose all dimensionality (time series, referrers). Why not only events? → Counting millions of rows per analytics request is slow. Store both; the counter is a materialized aggregate.

---

## Lesson 5 — API Design & Validation

**Files:** `src/validators/url.validator.js`, `src/controllers/`, `src/middleware/errorHandler.js`

Rules this codebase follows:

1. **Version the API** (`/api/v1`) — you will need v2, and URL versioning is the least clever option, which is why it works.
2. **Validate at the edge with Zod** — schemas are `.strict()` (unknown fields rejected), and errors map to a consistent envelope: `{error: {code, message, details, requestId}}`.
3. **Semantic status codes** — 201 created, 404 unknown code, 409 alias conflict, **410 Gone** for expired links (tells clients "existed, gone forever, stop retrying"), 429 rate limited.
4. **Guard the URL input** — this service *redirects users* to arbitrary URLs, so it's an open-redirect / SSRF amplifier by design. The validator rejects non-http(s) schemes (`javascript:`!), private IPs, localhost, and our own hostname (redirect loops).

**Common mistake:** validating in controllers with `if` chains. Schemas are declarative, testable (see `tests/unit/url.validator.test.js`), and self-documenting.

---

## Lesson 6 — Short Code Generation & Collision Handling

**Files:** `src/utils/base62.js`, `src/services/url.service.js`

The naive approach — `SELECT` to check if a code exists, then `INSERT` — has a **race condition**: two instances can both find the code free and both insert. With N app servers there is no way to fix this in application code.

The fix: let the database arbitrate. `INSERT` and catch the unique-constraint violation (Prisma error `P2002`), then retry with a fresh random code, up to 5 attempts. The unique index makes the check-and-insert **atomic**. At 3.5T possible codes even one collision is rare; five in a row means something is deeply wrong, so we return 503.

Custom aliases use the same mechanism but **don't retry** — the correct answer to "alias taken" is 409, not a different alias the user didn't ask for.

**Exercise:** Compute the collision probability for the first insert when 1B codes already exist. (≈ 1B/3.5T ≈ 0.03%.)

---

## Lesson 7 — Caching with Redis (Cache-Aside)

**Files:** `src/cache/urlCache.js`, `src/cache/redis.js`, `docs/Caching.md`

The read path: check Redis → on miss, read Postgres → write back to Redis with TTL → respond. Three refinements make this production-grade:

- **Negative caching:** unknown codes are cached as a sentinel for 60s, so bots hammering random codes hit Redis, not Postgres.
- **TTL jitter (+0–10%):** if a deploy warms thousands of keys at once, identical TTLs make them all expire together — a thundering herd onto Postgres. Jitter de-synchronizes expiry.
- **Expiry-aware TTL:** a link expiring in 90 seconds must not be cached for an hour. Cache TTL = min(default, time-to-expiry).
- **Fail-open:** every cache op is wrapped in try/catch. Redis down → log a warning, treat as a miss, serve from Postgres. A cache outage degrades latency, never availability.

**Invalidation:** update/delete write to Postgres *then* delete the cache key. Deleting (not updating) the key is safer under concurrency — the next read repopulates from the source of truth.

---

## Lesson 8 — Distributed Rate Limiting

**Files:** `src/middleware/rateLimiter.js`, `docs/RateLimiting.md`

In-memory limiters (like `express-rate-limit` defaults) break with N instances: each instance keeps its own count, so real limits multiply by N and vary by load-balancer luck. The counter must live in shared state: Redis.

Algorithm: **sliding window log** with sorted sets. Each request `ZADD`s a timestamped member; the check `ZREMRANGEBYSCORE`s entries older than the window and `ZCARD`s what's left. Exact (no fixed-window boundary burst), simple, and O(log n) per op. Cost: memory per request in flight — fine at our scale; at massive scale you'd switch to a Lua-scripted sliding *counter*.

Responses include `X-RateLimit-*` and `Retry-After` headers. And again: **fail open** — a Redis blip shouldn't 429 the world.

**Interview Q:** fixed window vs sliding log vs token bucket — know the burst behavior of each.

---

## Lesson 9 — Idempotency for Writes

**Files:** `src/middleware/idempotency.js`

Networks retry. Without protection, a retried `POST /shorten` creates duplicate links. The client sends an `Idempotency-Key` header; the middleware:

1. If Redis has a stored response for the key → replay it (with `Idempotency-Replayed: true`).
2. Otherwise take a short **lock** (`SET NX EX 30`) — a concurrent duplicate gets 409 instead of racing.
3. Wrap `res.json` to store the final `{status, body}` for 24h.

This is the same pattern Stripe uses. Note that 4xx responses are stored too — a validation failure replayed is still the correct answer for that key.

**Exercise:** why store the response rather than just "seen this key"? (Because the client retried precisely because it never *got* the response.)

---

## Lesson 10 — Async Analytics with BullMQ

**Files:** `src/jobs/clickQueue.js`, `src/jobs/worker.js`

A redirect must be fast; analytics writes are two DB statements. Coupling them means every click pays the write cost and a DB hiccup breaks redirects. So the redirect **enqueues** a click event (fire-and-forget) and a **separate worker process** consumes the queue: look up the URL, then transactionally increment `click_count` + insert a `click_events` row.

Design points: retries with exponential backoff (3 attempts), bounded job retention, and if Redis is down the event is **dropped and counted** (`click_events_dropped_total`) — losing a click beats failing a redirect. Analytics here is explicitly best-effort; the tradeoff is documented, which is what makes it a decision instead of a bug.

The worker runs as its own compose service — it scales independently and its failures can't take down the API.

---

## Lesson 11 — Observability

**Files:** `src/metrics/index.js`, `src/logger/index.js`, `src/middleware/httpLogger.js`, `src/controllers/health.controller.js`

Three pillars, all present:

- **Metrics (Prometheus):** `http_request_duration_seconds` histogram labeled by route/method/status (p95/p99 come from histogram quantiles), plus counters for cache hits/misses, redirects, collisions, rate-limited requests, dropped clicks. Watch the **cache hit ratio** — it's the health of the whole read path.
- **Logs (Pino):** structured JSON, request IDs generated (or propagated from `X-Request-Id`), auth headers redacted, 4xx logged as warn / 5xx as error. Grep by `requestId` to reconstruct any request's story.
- **Health:** `/api/v1/health` pings Postgres and Redis with latency. Postgres down → 503 `unhealthy` (remove from LB). Redis down → 200 `degraded` — the service still works, just slower. Encoding "degraded" as healthy-but-flagged is the difference between a blip and a cascading outage.

**Common mistake:** unbounded label cardinality (e.g., labeling metrics by raw URL path). We label by route *pattern*.

---

## Lesson 12 — Security Hardening

**Files:** `src/auth/jwt.js`, `src/middleware/auth.js`, `src/controllers/auth.controller.js`, `src/utils/crypto.js`, `src/app.js`

- **JWT admin auth:** login exchanges env-configured credentials for a signed token (issuer-checked, 1h expiry). Mutating endpoints require `Bearer` + `role: admin`.
- **Timing-safe comparison:** credentials are compared via SHA-256 + `crypto.timingSafeEqual` — naive `===` leaks length/prefix timing.
- **IP privacy:** analytics stores a **salted hash** of the IP, never the raw IP.
- **Transport hygiene:** Helmet headers, CORS allowlist, 10kb JSON body limit, `x-powered-by` disabled.
- **Input:** everything through Zod; URL guard blocks `javascript:`, private ranges, self-host (Lesson 5).

**Interview Q:** "JWT vs sessions?" → Stateless JWTs need no shared session store (fits our stateless tier) but can't be revoked before expiry without a denylist — acceptable for a 1h admin token, wrong for a banking app.

---

## Lesson 13 — Testing Strategy

**Files:** `tests/unit/*`, `tests/integration/api.test.js`

The pyramid, applied:

- **Unit tests** (31 of them, no infra): pure utilities tested directly; the service tested with the repository and cache **mocked at the module boundary** — which is exactly the payoff of Lesson 2's layering. Collision retry, negative cache, expiry (410), alias conflict — all covered in milliseconds.
- **Integration tests**: the full HTTP flow (shorten → redirect → analytics → auth → delete) via Supertest against real Postgres/Redis, gated behind `INTEGRATION=1` so `npm test` stays instant.

**Common mistake:** mocking so much that tests assert the mocks. The rule: mock at layer boundaries you own, never mock the thing under test.
**Exercise:** add a unit test proving the rate limiter fails open when Redis throws.

---

## Lesson 14 — Docker & Graceful Shutdown

**Files:** `Dockerfile`, `docker-compose.yml`, `src/server.js`

- **Multi-stage build:** deps + `prisma generate` in a build stage; the runtime stage runs as a **non-root user** with a container `HEALTHCHECK`.
- **Compose topology:** postgres + redis (with healthchecks) → api (runs `migrate deploy` then boots) → worker. `depends_on: condition: service_healthy` prevents the connect-crash-loop dance.
- **Graceful shutdown** (`server.js`): on SIGTERM — stop accepting connections, drain in-flight requests, close the queue, quit Redis, disconnect Prisma, with a 10s force-exit failsafe. Without this, every deploy kills mid-flight requests with 502s. `keepAliveTimeout` is set to 65s (above typical LB idle timeouts) to avoid a subtle race that causes intermittent 502s behind ALBs.

**Exercise:** `docker compose up`, fire requests in a loop, `docker compose stop api`, and watch zero requests fail.

---

## Lesson 15 — Scaling Story & Interview Review

**Files:** `docs/Scaling.md`, `docs/InterviewNotes.md`, `docs/Tradeoffs.md`

The ladder, from here to planet-scale:

1. **Now:** N stateless API nodes behind an LB; one Postgres; one Redis. Good to thousands of req/s.
2. **Read replicas** for analytics queries; Redis absorbs redirect reads anyway.
3. **Redis Cluster** when cache/rate-limit throughput outgrows one node.
4. **Postgres partitioning** of `click_events` by time (drop old partitions instead of DELETEs).
5. **Shard `urls`** by hash(short_code) only when writes outgrow one primary — at 40/sec, that's years away. Don't shard early; you lose transactions and simple uniqueness.
6. **CDN/edge redirects** for global latency.

The meta-lesson: every scaling step above was *enabled* by early decisions — stateless instances, Redis as shared state, denormalized counters, layered code. That's what "designed for scale" actually means: not building for 1M rps today, but not painting yourself into a corner.

Now go read `docs/InterviewNotes.md` and explain every decision in this repo out loud. If you can defend the tradeoffs, this project is yours in an interview, not just on your resume.
