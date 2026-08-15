# Redis Design

Redis plays four roles here — each with distinct keys, TTLs, and failure behavior:

| Role | Keys | TTL | On Redis failure |
|---|---|---|---|
| URL cache | `url:{code}` | 1h + jitter (capped by link expiry) | treat as miss → Postgres |
| Negative cache | `url:{code}` = `__miss__` | 60s | treat as miss |
| Rate limiting | `rl:{scope}:{ip}` (sorted set) | window | **fail open** (allow) |
| Idempotency | `idem:{key}`, `idem:lock:{key}` | 24h / 30s | fail open (no replay) |
| Click queue (BullMQ) | `bull:click-events:*` | managed | event dropped + counted |

## Client Configuration (`src/cache/redis.js`)

- `enableOfflineQueue: false` — when Redis is down, commands **reject immediately** instead of buffering. Buffered commands would make every request hang for the reconnect timeout; instant rejection lets fail-open paths respond in microseconds.
- `maxRetriesPerRequest: 1` + bounded `retryStrategy` — fast failure, background reconnection.
- The server connects **eagerly at boot** (but tolerates failure) so the first user request never pays connection latency.
- BullMQ gets its **own connections** with `maxRetriesPerRequest: null` (required by BullMQ's blocking commands) — queue traffic can't starve cache traffic.

## The Fail-Open Doctrine

Redis here is an *accelerator and coordinator*, never the source of truth. So every Redis interaction answers: "what happens when this fails?"

```mermaid
flowchart TD
    Q[Redis operation fails] --> C{Which role?}
    C -->|Cache| M[Treat as miss → Postgres serves]
    C -->|Rate limit| O[Allow request, log, count metric]
    C -->|Idempotency| I[Process normally, no replay protection]
    C -->|Queue| D[Drop click, increment dropped counter]
```

Availability of redirects beats strictness of everything else. The one thing you must do when failing open: **log it and metric it** (`rate_limited_total`, `click_events_dropped_total`) so degradation is visible, not silent.

## Memory Notes

Values are compact JSON (`{id, u, e}` — short keys on purpose). 1M hot URLs ≈ low hundreds of MB. Set `maxmemory` + `allkeys-lru` in production: the cache is repopulatable by definition, so LRU eviction is safe.
