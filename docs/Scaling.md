# Scaling Story: 100 req/s → 100k req/s

```mermaid
flowchart TD
    S1[Stage 1: N stateless nodes\n1 Postgres · 1 Redis] --> S2[Stage 2: Postgres read replicas\nanalytics off the primary]
    S2 --> S3[Stage 3: Redis Cluster\ncache + limits sharded by key]
    S3 --> S4[Stage 4: Partition click_events by month\ndrop, don't DELETE]
    S4 --> S5[Stage 5: Shard urls by hash short_code]
    S5 --> S6[Stage 6: Edge/CDN redirects\nregional presence]
```

## Stage 1 — What this repo ships (thousands of req/s)

Stateless API tier scales horizontally with zero code changes: cache, rate limits, idempotency, and the queue already live in shared Redis. One Postgres primary comfortably handles 40 writes/sec and the ~10% of reads that miss cache.

**Bottleneck that appears next:** analytics queries competing with redirect lookups on the primary.

## Stage 2 — Read replicas

Route `getAnalytics` and reporting to replicas; redirects and writes stay on the primary. Accept replica lag (seconds) for analytics — nobody needs click counts to be transactionally fresh.

**Next bottleneck:** single Redis node (~100k simple ops/sec ceiling, plus memory).

## Stage 3 — Redis Cluster

Keys already shard naturally (`url:{code}`, `rl:{scope}:{ip}` hash to slots independently). One caveat: multi-key ops must stay in one slot — our operations are all single-key or same-key, so no code changes.

**Next bottleneck:** `click_events` table size (billions of rows; index bloat, slow vacuums).

## Stage 4 — Time partitioning

Partition `click_events` by month. Queries prune to relevant partitions; retention becomes `DROP PARTITION` (instant) instead of `DELETE` (hours of vacuum pain).

**Next bottleneck:** write throughput / working set on the `urls` primary — realistically only at 100× current write volume.

## Stage 5 — Shard `urls`

Shard by `hash(short_code)`: the code itself routes both writes and reads to the right shard, and the unique constraint remains local to one shard, so collision handling still works unchanged. Costs: no cross-shard transactions, harder migrations, ops burden. This is why you shard *last*.

## Stage 6 — Edge

Redirects are tiny and cacheable: run resolve logic at edge PoPs (or CDN with short TTLs) keyed off the same cache-entry shape. Analytics events stream back asynchronously — which the architecture already does.

## The Principle

Each stage was cheap because earlier stages didn't block it: statelessness (Stage 1) is what makes 2–6 possible. "Scalable design" = not needing to rewrite to scale.
