# Architecture

## Layering

```
Web / mobile client
        │  HTTPS, bearer token
        ▼
Express app  ── helmet, CORS, rate limit, request log
        │
Route layer  ── authenticate → requirePermission → validate(zod)
        │
Service layer ── business rules, transactions, audit, notifications
        │
Prisma ── PostgreSQL · object storage · (Redis, queues)
```

The client never reaches the database. Routes hold no business rules: they
authenticate, authorise, validate, and delegate to a service.

## Modules

Each module owns `*.routes.ts` (HTTP), `*.service.ts` (rules) and
`*.schema.ts` (validation). The public product name is a branding layer over
a plain technical namespace, so no internal code depends on the brand.

| Product name | Code path | Namespace | Owns |
|---|---|---|---|
| AccessCore | `modules/access` | `/api/v1/access` | Sign-in, tokens, password lifecycle |
| FleetCore | `modules/fleet` | `/api/v1/fleet` | Trucks, assignments, status |
| InspectFlow | `modules/inspect` | `/api/v1/inspect` | DVIRs and inspection items |
| RepairFlow | `modules/repair` | `/api/v1/repair` | Defects, work orders, approval |
| AssetVault | `modules/assets` | `/api/v1/assets` | Truck history, files |
| NotifyCore | `modules/notify` | `/api/v1/notify` | Notifications and channels |
| AdminCore | `modules/admin` | `/api/v1/admin` | Users, company administration |
| AuditCore | `modules/audit` | (internal) | Audit trail |

## Multi-tenancy

Every tenant-owned row carries `companyId`, indexed. The tenant is derived
**only** from the authenticated user (`tenantId(req)`), never from a body,
query or path value a client controls. Reads filter on it, writes set it, and
a lookup for a record outside the caller's company returns `404` rather than
`403` so IDs cannot be probed for existence.

A super admin has no `companyId`; they act on a company by naming it
explicitly, which keeps the same code path rather than bypassing it.

## Permissions

`lib/permissions.ts` holds the catalogue (`dvir.submit`, `truck.release`, …)
and the default grants per system role. Roles and permissions are database
rows, so custom roles are additive later. `authenticate` reloads a user's
live roles on every request, so revoking a role or deactivating an account
takes effect immediately rather than when a token expires.

The frontend uses the permission list from `/access/me` to decide what to
show. The backend re-checks independently — the UI is never the control.

## Transactions

Any operation touching several tables runs inside one transaction. DVIR
submission is the clearest case: the DVIR, its items, each defect, a work
order per defect, the truck status change, the truck event, notifications and
audit rows all commit together or not at all. A test asserts nothing is left
behind when submission fails partway.

## Idempotency and offline

A driver's device may lose connectivity mid-inspection. The client sends an
`idempotencyKey` with the submission; a retry with the same key returns the
original DVIR (HTTP 200) instead of creating a duplicate (201), enforced by a
unique index on `(companyId, idempotencyKey)`.

## Numbering

`DVIR-2026-0000128` and `WO-2026-0000042` come from a `counters` row per
company, kind and year, incremented inside the same transaction — so
sequences are per tenant and cannot collide under concurrency.

## Notifications

Business logic calls `notify()` with recipients and a type. In-app rows are
written transactionally; external channels (email, SMS, push) register
themselves via `registerChannel` and are dispatched outside the transaction,
where a provider failure is logged and never rolls back the operation. No
module knows which providers exist.

## Extending

A new module gets a directory under `modules/`, permission keys in the
catalogue, a Prisma migration, routes mounted in `app.ts`, an OpenAPI entry,
and tests. Nothing else changes.
