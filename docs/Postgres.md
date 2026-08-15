# PostgreSQL Design

## Schema

```mermaid
erDiagram
    urls ||--o{ click_events : has
    urls {
        bigint id PK
        varchar(16) short_code UK
        varchar(2048) original_url
        boolean is_custom_alias
        bigint click_count
        timestamptz expires_at
        timestamptz created_at
        timestamptz updated_at
    }
    click_events {
        bigint id PK
        bigint url_id FK
        timestamptz occurred_at
        varchar(512) referrer
        varchar(512) user_agent
        varchar(64) ip_hash
    }
```

## Why It Looks This Way

**`short_code` UNIQUE** — one index serves three jobs: lookup path for every redirect, collision arbiter for code generation (the `INSERT ... P2002` pattern), and alias-conflict detection. This is the single most load-bearing line in the schema.

**Denormalized `click_count`** — analytics reads one row instead of `COUNT(*)` over a table that grows by thousands of rows/hour. The worker keeps it consistent by updating counter + event in one transaction. Classic space-for-time trade.

**`(url_id, occurred_at)` composite index** — serves "recent clicks for X" (index scan, newest first) and "clicks per day for X" (range scan) with no filesort.

**`TIMESTAMPTZ`**, **`BIGINT` keys**, **`ON DELETE CASCADE`** (deleting a link cleans its events), **VARCHAR caps** matching validator limits — the DB enforces what the app promises.

## Query Patterns

| Query | Served by |
|---|---|
| Redirect lookup | unique index on `short_code` |
| Collision check | same index, via INSERT failure |
| Recent clicks | `(url_id, occurred_at)` desc |
| Clicks/day (7d) | `date_trunc` + range on same index |

## Migrations

Committed SQL in `prisma/migrations/`, applied by `prisma migrate deploy` at container boot. Never `db push` in production — you want reviewable, ordered, reproducible schema history.

## Growth Plan

1. Analytics queries → read replica.
2. `click_events` → time-based partitioning (drop old partitions; never mass-DELETE).
3. Only if writes outgrow one primary: shard `urls` by `hash(short_code)` — uniqueness stays local per shard because the code determines the shard.
