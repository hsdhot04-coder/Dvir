# Deployment

## Topology

```
TLS load balancer → API containers (stateless, N replicas)
                         ├── managed PostgreSQL (primary + replica)
                         ├── managed Redis
                         └── S3-compatible object storage
```

The API holds no local state, so replicas scale horizontally. Sessions live
in the database, not in memory.

## Build and release

```bash
docker build -f apps/api/Dockerfile -t dvir-api:$(git rev-parse --short HEAD) .
```

The image is multi-stage: build tooling is discarded, the runtime installs
production dependencies only and runs as the non-root `node` user, with a
`HEALTHCHECK` against `/health`.

Release order matters:

1. Apply migrations (`npm run migrate`) as a separate step **before** rolling
   out new containers.
2. Roll out the new image gradually, watching `/health` and error rates.
3. Keep migrations backward-compatible for one release so an old container
   and a new one can run against the same schema during the rollout.

## Required configuration

Set every variable in `.env.example`. In particular generate real secrets —
production refuses to start on placeholders:

```bash
openssl rand -base64 48   # JWT_ACCESS_SECRET
openssl rand -base64 48   # JWT_REFRESH_SECRET
```

Set `NODE_ENV=production`, `WEB_ORIGIN` to the real web origin, and point
`DATABASE_URL` at the managed database with TLS required.

## Backups

- **Frequency** — automated daily full backup plus continuous WAL archiving,
  giving point-in-time recovery.
- **Retention** — 30 days of daily backups, 12 monthly archives. Match the
  longest retention to your DVIR record-retention obligation, which is
  typically longer than the operational window.
- **Scope** — the database and the object store both need backing up; a
  restored database referencing missing photos is an incomplete restore.
- **Recovery** — restore the latest base backup, replay WAL to the target
  timestamp, run `npm run migrate` to confirm schema state, point the API at
  the restored instance, verify sign-in and a truck history read.
- **A backup is not a backup until a restore has been tested.** Schedule a
  quarterly restore drill into a scratch environment and record how long it
  took; that number is your real recovery time.

## Monitoring

Logs are structured JSON (pino) with credentials redacted — ship them to a
log platform and alert on:

- 5xx rate and `INTERNAL_ERROR` counts
- authentication failures and lockouts (credential stuffing)
- database connection errors and slow queries
- notification delivery failures
- upload failures once storage handlers land

`/health` is the liveness endpoint. Add an error-monitoring platform (Sentry
or equivalent) by initialising it in `src/index.ts`; the error handler is
already the single funnel for unhandled failures.

## Rollback

- **Application** — redeploy the previous image tag. The API is stateless, so
  this is immediate.
- **Database** — forward-only. Ship a corrective migration; if data was lost,
  restore from the pre-deploy backup (see above). This is why migrations are
  applied as a separate, reviewable step.

## Pre-launch checklist

- [ ] Real secrets set; placeholders rejected
- [ ] TLS terminating, HSTS on, `WEB_ORIGIN` correct
- [ ] Migrations applied; seed run **without** demo data
- [ ] At least one real company manager account created
- [ ] Automated backups on and a restore rehearsed
- [ ] Log shipping and alerts live
- [ ] Rate limiting moved to Redis if running multiple replicas
- [ ] `npm test` green against a production-like database
