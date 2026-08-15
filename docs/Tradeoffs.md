# Tradeoffs Ledger

Every non-obvious decision, what it bought, and what it cost. This file is the honest half of the design.

| Decision | Chose | Over | Bought | Cost / accepted risk |
|---|---|---|---|---|
| Redirect status | 302 | 301 | analytics + editable/expirable links | browsers re-request every click (~ms) |
| Code generation | random Base62 + insert-retry | sequential id encode / pre-generated pool | non-enumerable, zero coordination between instances | rare retry round-trip; theoretical 503 after 5 collisions |
| Collision handling | DB unique constraint | check-then-insert | race-free with N instances | relies on catching P2002 (driver-specific) |
| Caching | cache-aside + negative cache | write-through | only hot keys cached; cache is disposable | first read per key pays DB latency |
| Cache invalidation | delete-on-write + TTL bound | versioned keys / pub-sub broadcast | simple, mostly-correct | rare stale window ≤ TTL after concurrent edit |
| Rate limiting | sliding-window log (sorted set) | fixed window / token bucket / Lua counter | exact limits, readable code | O(n) memory per window; tiny race at boundary (Lua fixes) |
| Rate limit failure | fail open | fail closed | Redis blip ≠ outage | brief window with no limits (logged + counted) |
| Click analytics | async queue, drop-on-failure | synchronous write / Kafka | redirect latency independent of DB; simple ops | clicks are best-effort; BullMQ ties us to Redis durability |
| Click storage | counter + event rows | either alone | fast reads and full dimensionality | dual-write kept consistent via one transaction in worker |
| Analytics endpoint | public | JWT-protected | simpler demo UX | anyone with a code sees its stats — flip to `requireAdmin` in one line |
| Auth | env-credential + JWT | user table + hashed passwords | right-sized for single-admin service | no multi-user, no revocation before expiry |
| ORM | Prisma | raw pg / knex | typed queries, migration tooling | engine binary weight; P-code error coupling |
| Migrations | on container boot | separate deploy job | zero-touch compose UX | thundering-herd risk at high replica counts (deploy-job at scale) |
| Runtime image | keeps prisma CLI | pruned prod-only deps | self-migrating containers | ~80MB bigger image |
| IP handling | salted hash only | raw IP | privacy by default | can't do geo lookups later without re-collecting |
| Monolith | one service + worker | microservices | debuggable, deployable by one person | split along queue seam later if teams grow |

The pattern worth internalizing: for every "we chose X," the cost column is *written down*. Undocumented tradeoffs become incidents; documented ones become roadmap.
