# Rate Limiting

## Why It Must Be Distributed

An in-memory counter on each of N instances gives each client N× the intended budget, distributed by load-balancer luck. The counter must live where all instances can see it: Redis.

## Algorithm Comparison

| Algorithm | Burst behavior | Memory | Verdict |
|---|---|---|---|
| Fixed window | 2× limit at window boundary | O(1) | boundary flaw |
| Sliding window log | exact | O(requests) | **chosen** — exact + simple |
| Sliding counter | ~exact (weighted) | O(1) | the upgrade at huge scale |
| Token bucket | allows configured bursts | O(1) | best when bursts are a feature |

## Implementation (sorted sets)

```mermaid
sequenceDiagram
    participant M as Middleware
    participant R as Redis
    M->>R: MULTI: ZREMRANGEBYSCORE (drop old) + ZCARD (count)
    R-->>M: count in window
    alt count >= max
        M-->>M: 429 + Retry-After
    else allowed
        M->>R: MULTI: ZADD now + PEXPIRE window
        M-->>M: next() + X-RateLimit headers
    end
```

Key: `rl:{scope}:{ip}` — scopes are `api` (300/min), `write` (30/min), `auth` (10/min), `redirect` (300/min). Writes and login are scarcer resources than reads, so they get tighter budgets; layered scopes mean a spammer exhausts `write` long before touching read capacity.

## Operational Choices

- **Fail open** on Redis errors — a cache blip must not turn into a sitewide 429. Logged + counted (`rate_limited_total` tracks genuine rejections).
- **`Retry-After` + `X-RateLimit-*` headers** — well-behaved clients back off instead of hammering.
- **Keyed by IP** (with `trust proxy` set correctly!) — behind a proxy without `trust proxy`, every client shares the LB's IP and you rate-limit the world. For authenticated APIs, key by user/API key instead.

## Interview Nugget

The check-then-add here is two round trips and technically admits a small race at the boundary (two concurrent requests both pass ZCARD). The production-exact fix is a Lua script doing count+add atomically server-side. We accept the ~1-request slop for clarity — and say so out loud, which is what interviewers actually grade.
