# DVIR Fleet

Fleet vehicle inspection and maintenance platform. Replaces paper DVIRs with
a workflow that runs from the driver's walk-around through to the manager
releasing the truck back into service.

> **Status:** the backend (V1 core workflow) is built, migrated and tested
> against PostgreSQL. The production web client is not built yet — see
> [Current status](#current-status).

## The workflow

```
Driver → DVIR → Defect → Work order → Mechanic → Repair
      → Manager review → Truck release → Driver notification → Truck history
```

Two rules shape the whole design:

- **Completing a repair never releases a truck.** A finished work order goes
  to `WAITING_FOR_APPROVAL`; only a manager approval returns the truck to
  service.
- **Nothing operational is destroyed.** DVIRs are voided, trucks and users
  are deactivated, and every administrative action writes an audit record.

## Tech stack

| Layer | Choice |
|---|---|
| API | Node 22, TypeScript, Express, Zod |
| Database | PostgreSQL 16 via Prisma |
| Auth | bcrypt password hashing, JWT access tokens, rotating refresh tokens |
| Storage | S3-compatible object storage (MinIO locally) |
| Tests | Vitest + Supertest against a real database |
| Web | React, TypeScript, Tailwind (`apps/web`) |

## Local installation

```bash
npm install
cp .env.example apps/api/.env          # then fill in the secrets
docker compose up -d postgres redis    # or point DATABASE_URL at your own
npm run migrate                        # apply migrations
npm run seed                           # roles, permissions, dev sample data
npm run dev:api                        # http://localhost:4000
```

Generate real secrets — the API refuses to start in production on the
placeholder values:

```bash
openssl rand -base64 48   # JWT_ACCESS_SECRET
openssl rand -base64 48   # JWT_REFRESH_SECRET
```

### Environment variables

Every variable is documented in [`.env.example`](.env.example). The required
ones are `DATABASE_URL`, `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET`;
startup fails with a specific message if any are missing or too short.

### Development accounts

`npm run seed` creates a fictional company **outside production only**:

| Email | Role |
|---|---|
| manager@demo-transportation.test | Company Manager |
| driver@demo-transportation.test | Driver |
| mechanic@demo-transportation.test | Mechanic |

All use `DevPassword123`. These are development fixtures and are never
created when `NODE_ENV=production`.

## Running tests

The suite runs against a real PostgreSQL database (never mocks) and
truncates between tests:

```bash
createdb dvir_test
DATABASE_URL=postgresql://.../dvir_test npx prisma migrate deploy --workspace @dvir/api
npm test
```

33 tests cover the end-to-end workflow, tenant isolation, role permissions,
authentication and DVIR integrity rules.

## API documentation

With the API running:

- Interactive: <http://localhost:4000/docs/api>
- Raw OpenAPI: <http://localhost:4000/docs/api.json>

See [API.md](API.md) for the endpoint reference and module map.

## Docker

```bash
docker compose up --build
```

Brings up Postgres, Redis, MinIO and the API. Production deployments should
use managed database and storage services instead of these containers.

## Further documentation

- [ARCHITECTURE.md](ARCHITECTURE.md) — layering, modules, request flow
- [API.md](API.md) — endpoints, error format, versioning
- [DATABASE.md](DATABASE.md) — schema, indexes, migrations
- [SECURITY.md](SECURITY.md) — authentication, tenancy, threat controls
- [DEPLOYMENT.md](DEPLOYMENT.md) — deploy, backups, monitoring, rollback

## Current status

**Built and verified**

- Multi-tenant data model with company-scoped isolation
- Authentication: login, refresh rotation, logout, password reset, change
  password, account lockout, session revocation
- Roles and a central permission catalogue (26 permissions, 4 system roles)
- Fleet: trucks, driver assignment, status lifecycle, archival
- DVIR: walk-around submission, drafts, defect capture, idempotent offline
  retry, correction window and locking, void with audit
- Defects and work orders, mechanic claim/update/complete
- Manager review: approve, release, or return to the shop
- Notifications with a channel abstraction (in-app implemented)
- Truck history timeline, fleet summary, audit trail
- OpenAPI documentation, Docker, structured logging

**Not built yet**

- Production web client (`apps/web` still holds the sales demo)
- File upload endpoints (schema and storage config exist; the S3 put/get
  handlers are not written)
- Training, policy, reporting and super-admin console modules
- Redis-backed rate limiting (currently in-process) and background queues
