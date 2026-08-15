# Architecture

## System Overview

```mermaid
flowchart LR
    C[Clients] --> LB[Load Balancer]
    LB --> A1[API instance 1]
    LB --> A2[API instance 2]
    LB --> AN[API instance N]
    A1 & A2 & AN --> R[(Redis\ncache · rate limits · queue)]
    A1 & A2 & AN --> P[(PostgreSQL\nsource of truth)]
    R --> W[Click Worker]
    W --> P
```

Every API instance is **stateless** — all shared state (cache, rate-limit counters, idempotency records, job queue) lives in Redis, and durable state lives in Postgres. Kill any instance; nothing is lost. Add instances; nothing needs coordination.

## Capacity Model

| Metric | Assumption | Result |
|---|---|---|
| New URLs | 100M/month | ~40 writes/sec |
| Read:write ratio | 100:1 | ~4,000 redirects/sec |
| Row size | ~500 bytes | ~50 GB/year |
| Code space | Base62, 7 chars | 62^7 ≈ 3.5×10^12 |

Reads dominate by two orders of magnitude → the design optimizes the redirect path.

## Read Path (redirect)

```mermaid
sequenceDiagram
    participant U as User
    participant API
    participant R as Redis
    participant PG as Postgres
    participant Q as Queue/Worker
    U->>API: GET /abc1234
    API->>R: GET url:abc1234
    alt cache hit (~90%)
        R-->>API: {url, expiry}
    else miss
        API->>PG: SELECT by short_code
        PG-->>API: row
        API->>R: SET url:abc1234 (TTL+jitter)
    end
    API--)Q: enqueue click (fire & forget)
    API-->>U: 302 Location: original URL
    Q->>PG: increment count + insert event (async)
```

The redirect never waits on analytics. Expired links return **410 Gone**; unknown codes are negative-cached and return **404**.

## Write Path (shorten)

Rate limit → idempotency check → validate (Zod, SSRF/open-redirect guards) → generate Base62 code → `INSERT`; on unique violation (P2002) retry with a new code (max 5) → warm cache → 201.

The DB unique constraint is the only collision arbiter — correct with any number of instances.

## Design Decisions in One Line Each

- **302 not 301** → keeps analytics and the ability to edit/expire links.
- **Random codes not sequential** → non-enumerable, no hotspots.
- **Cache-aside not write-through** → Postgres stays the single source of truth; cache loss is harmless.
- **Queue for clicks** → redirect latency decoupled from write load.
- **Fail-open on Redis** → cache/limits degrade gracefully; availability > strictness.
