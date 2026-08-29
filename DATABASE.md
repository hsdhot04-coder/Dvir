# Database

PostgreSQL 16, accessed through Prisma. Schema:
[`apps/api/prisma/schema.prisma`](apps/api/prisma/schema.prisma).

## Entities

| Group | Tables |
|---|---|
| Tenancy | `companies`, `company_settings`, `feature_flags` |
| Identity | `users`, `roles`, `permissions`, `role_permissions`, `user_roles`, `sessions` |
| Fleet | `trucks`, `driver_truck_assignments`, `truck_events` |
| Inspection | `dvirs`, `dvir_items` |
| Repair | `defects`, `work_orders`, `work_order_parts` |
| Support | `files`, `notifications`, `audit_logs`, `counters` |

## Tenancy

Every tenant-owned table carries `companyId` with a foreign key to
`companies` and an index. Isolation is enforced in the service layer: each
query filters on the company derived from the authenticated user. Row-level
security is a natural future hardening step but is not what the guarantee
currently rests on — the isolation tests do.

## Indexes

Beyond primary keys:

- `companyId` on every tenant table, plus composite `(companyId, status)` on
  `trucks`, `dvirs`, `defects`, `work_orders`
- `trucks (companyId, unitNumber)` unique — no duplicate unit numbers
- `dvirs (companyId, dvirNumber)` and `work_orders (companyId, workOrderNumber)` unique
- `dvirs (companyId, idempotencyKey)` unique — duplicate-submission protection
- `truck_events (truckId, createdAt)` — history reads
- `notifications (userId, readAt)` — unread badge
- `audit_logs (companyId, createdAt)`, `(actorId)`, `(action)`
- `sessions (refreshTokenHash)` unique, `(userId)`, `(expiresAt)`
- `users (email)` unique, `(companyId, status)`

## Integrity

Multi-table operations run in one transaction. DVIR submission writes the
DVIR, items, defects, work orders, truck status, truck event, notifications
and audit rows atomically.

Sequential numbers come from `counters`, keyed `<companyId>:<kind>:<year>`
and incremented inside the transaction, so concurrent submissions cannot
produce a duplicate number.

Records are never silently destroyed: DVIRs are `VOIDED` with a reason,
trucks and users are deactivated. Deletion cascades exist only for
company-level teardown.

## Migrations

```bash
npm run migrate:dev --workspace @dvir/api -- --name add_something   # author
npm run migrate                                                     # deploy
```

Migrations are committed to the repository and applied by CI/deployment.
Never modify a production database by hand.

**Rollback.** Prisma has no automatic down-migration. Treat every migration
as forward-only: deploy additive changes first (add a nullable column,
backfill, then start writing it), and ship a new migration to reverse a
mistake. For a destructive change, take a verified backup immediately before
deploying — that backup is the rollback path.

## Seeding

`npm run seed` is idempotent. It always creates roles and permissions; the
fictional demo company is skipped when `NODE_ENV=production`.
