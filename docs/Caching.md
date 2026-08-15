# Caching Strategy

## Cache-Aside (Lazy Loading)

```mermaid
sequenceDiagram
    participant API
    participant R as Redis
    participant PG as Postgres
    API->>R: GET url:abc
    alt hit
        R-->>API: entry
    else miss
        API->>PG: SELECT
        PG-->>API: row
        API->>R: SET url:abc TTL+jitter
    end
```

Why cache-aside over write-through: only *requested* URLs occupy cache memory (many links are shortened and rarely clicked), the cache can be flushed with zero correctness impact, and Postgres remains the sole source of truth.

## The Four Refinements

1. **Negative caching** — unknown codes cached as sentinel `__miss__` for 60s. Without it, a bot scanning random codes turns into a Postgres load test ("cache penetration"). Short TTL keeps a just-created link's 404 window small.

2. **TTL jitter (+0–10%)** — identical TTLs on mass-warmed keys expire simultaneously → synchronized stampede on Postgres. Jitter spreads expiry over minutes.

3. **Expiry-aware TTL** — `ttl = min(default, secondsUntilLinkExpiry)`. A link expiring in 90s cached for 1h would serve stale redirects for 58 minutes. The cache may also hold an entry whose embedded expiry has passed — the read path checks `e <= now`, invalidates, and returns 410.

4. **Fail-open reads/writes** — every cache op catches errors and degrades to Postgres.

## Invalidation

On PATCH/DELETE: write Postgres first, then `DEL` the key. Delete-not-update, because a concurrent reader mid-flight can overwrite an *updated* value with stale data, but after a *delete* the next read repopulates from the source of truth. TTL bounds the blast radius of any missed invalidation.

Known gap (documented, accepted): with multiple replicas, a rare interleaving can re-cache stale data for one TTL. Fixes (versioned keys, short TTLs on hot-updated links) are listed in Tradeoffs.md — a link shortener tolerates seconds of staleness on *edits*, which are rare.

## What to Watch

`cache_hits_total / (hits + misses)` — the hit ratio *is* the read path's health. A drop means: TTL too short, key eviction (memory pressure), or a bot scanning cold codes.
