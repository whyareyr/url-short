# Deployment

## Local / Single Host

```bash
docker compose up --build
```

Boot order enforced by healthchecks: Postgres + Redis become healthy → API runs `prisma migrate deploy` then starts → worker starts. The API container has its own `HEALTHCHECK` hitting `/api/v1/health`.

## The Image

Multi-stage `node:20-alpine`: build stage runs `npm ci` + `prisma generate`; runtime stage runs as a **non-root user**. The prisma CLI is kept in the runtime image so containers self-migrate on boot (size-vs-simplicity trade, noted in Tradeoffs.md).

## Production Topology (cloud-agnostic)

```mermaid
flowchart LR
    DNS --> LB[Load balancer / Ingress\nTLS termination]
    LB --> API1[api pod]
    LB --> API2[api pod xN]
    API1 & API2 --> RD[(Managed Redis)]
    API1 & API2 --> PG[(Managed Postgres)]
    W[worker pod] --> RD
    W --> PG
    PROM[Prometheus] --> API1 & API2
```

Checklist:

- **Secrets** from a secret manager (never baked into images). The app refuses to boot with weak/missing `JWT_SECRET` or `ADMIN_PASSWORD` — that's intentional.
- **Managed Postgres/Redis** (RDS/ElastiCache, Cloud SQL/Memorystore…) — backups, failover, and patching are not your differentiator.
- **`TRUST_PROXY=true`** behind the LB, and LB idle timeout **below** the app's 65s keepAliveTimeout (already set) to avoid intermittent 502s.
- **Migrations**: at small scale, migrate-on-boot is fine (first new pod wins; `migrate deploy` is idempotent and lock-guarded). At larger scale, run migrations as a separate pre-deploy job/init container.
- **Rolling deploys work out of the box**: SIGTERM → graceful drain (close listener, finish in-flight, flush, exit) within the 10s budget — set the orchestrator's grace period ≥ 15s.
- **Scaling signals**: HPA on CPU is fine to start; the honest signal is p99 of `http_request_duration_seconds` and the cache hit ratio.

## CI Sketch

lint → `npm test` (unit, no infra) → spin postgres+redis service containers → `migrate deploy` → `npm run test:integration` → build image → push → deploy. Every stage of that pipeline exists in this repo already as an npm script.
