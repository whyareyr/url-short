# Interview Notes

How to present this project, and the follow-ups you should expect.

## The 60-Second Pitch

"I built a distributed URL shortener — the interesting part isn't shortening URLs, it's that every instance is stateless and all coordination happens through Redis and Postgres constraints. Redirects serve ~90% from cache with negative caching against scanners; short-code collisions are resolved atomically by the DB's unique constraint rather than check-then-insert, so it's race-free across N instances; clicks go through a queue so analytics load can never slow a redirect; and rate limiting is a Redis sliding window shared by all instances, failing open with metrics when Redis blips. It ships with Prometheus histograms, structured logs with request IDs, graceful shutdown, and a test pyramid."

## Expected Follow-Ups (with strong answers)

**"Why 302 and not 301?"** 301 is cached permanently by browsers → you lose analytics and the ability to edit/expire. 302 keeps every click observable. (Bonus: 308/307 preserve method; irrelevant for GET redirects.)

**"Walk me through what happens when two servers generate the same code simultaneously."** Both INSERT; the unique index lets one commit and the other gets a constraint violation (P2002); the loser retries with a fresh code. The database is the arbiter — application-level checks can't be race-free without it.

**"Redis dies. What happens?"** Redirects: cache misses → Postgres, slower but correct. Rate limiting and idempotency: fail open, logged and counted. Click events: dropped, counted. Health endpoint reports `degraded` (200) — LB keeps instances in rotation because they *work*. Postgres dying is the real outage: health goes 503 `unhealthy`.

**"How do you avoid the thundering herd?"** Three layers: TTL jitter so keys don't expire in sync; negative caching so scanners hit Redis; and if I needed more, a per-key mutex or stale-while-revalidate on the fill path.

**"Why a queue for clicks instead of just an async DB write in-process?"** In-process async still consumes the API's DB pool and dies with the process on deploys. The queue gives retries, backpressure, an independent failure domain, and lets the worker scale separately.

**"Where does this break at 100× traffic?"** In order: analytics on the primary (→ read replicas), single Redis node (→ cluster), click_events size (→ time partitioning), and only far later the urls primary (→ shard by hash(short_code), which keeps uniqueness shard-local). See Scaling.md.

**"How would you add per-user links?"** users table, `owner_id` FK on urls, real password hashing (argon2), JWT carries user id, authorization checks in the service layer, rate limits keyed by user id instead of IP.

**"What's the ugliest part?"** (Have an answer — self-awareness scores.) The rate limiter's check-then-add spans two Redis round trips, admitting a tiny boundary race a Lua script would close; and cache invalidation under concurrent edit can re-cache stale data for one TTL. Both are documented in Tradeoffs.md with the fix named.

## Resume Bullets (defensible phrasing)

- Engineered a distributed URL shortener (Node.js/Express/PostgreSQL/Redis) using cache-aside with negative caching to serve ~90% of redirects from Redis, designed and load-tested toward 20K+ reads/sec on a stateless, horizontally scalable tier.
- Implemented race-free Base62 short-code generation via DB unique-constraint arbitration with retry, idempotent write APIs, and a Redis sliding-window rate limiter shared across instances.
- Shipped production tooling: Dockerized multi-service deploy, JWT admin APIs, Prometheus p95/p99 histograms, structured Pino logging with request correlation IDs, graceful shutdown, and unit+integration test suites.

Rule for the interview: never state a number you can't derive on the whiteboard. Every number in these bullets traces to Architecture.md's capacity model.
