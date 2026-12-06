# API reference

Base path `/api/v1`. Interactive docs at `/docs/api`, raw spec at
`/docs/api.json`.

## Response format

Success:

```json
{ "success": true, "data": { } }
```

Paginated success adds `meta`:

```json
{ "success": true, "data": [], "meta": { "page": 1, "pageSize": 25, "total": 0, "totalPages": 1 } }
```

Failure — always a stable machine-readable `code`; stack traces are never
returned:

```json
{ "success": false, "error": { "code": "DVIR_LOCKED", "message": "This DVIR can no longer be edited." } }
```

Common codes: `UNAUTHORIZED`, `INVALID_CREDENTIALS`, `ACCOUNT_LOCKED`,
`ACCOUNT_INACTIVE`, `FORBIDDEN`, `NOT_FOUND`, `VALIDATION_ERROR`,
`DVIR_LOCKED`, `ALREADY_CLAIMED`, `NOT_AWAITING_APPROVAL`, `RATE_LIMITED`,
`INTERNAL_ERROR`.

## Authentication

`POST /access/login` returns a short-lived access token (15 min) and a
refresh token (30 days). Send the access token as `Authorization: Bearer …`.
When it expires, call `POST /access/refresh`; the presented refresh token is
revoked and replaced in the same call.

## Endpoints

### AccessCore — `/access`
| Method | Path | Permission |
|---|---|---|
| POST | `/login` | public |
| POST | `/refresh` | public |
| POST | `/logout` | public (token in body) |
| POST | `/forgot-password` | public |
| POST | `/reset-password` | public |
| POST | `/change-password` | authenticated |
| GET | `/me` | authenticated |

### FleetCore — `/fleet`
| Method | Path | Permission |
|---|---|---|
| GET | `/vehicles` | `truck.view` |
| GET | `/my-vehicles` | `truck.view` |
| GET | `/vehicles/:id` | `truck.view` |
| POST | `/vehicles` | `truck.create` |
| PATCH | `/vehicles/:id` | `truck.edit` |
| POST | `/vehicles/:id/archive` | `truck.archive` |
| POST | `/vehicles/:id/assign-driver` | `truck.edit` |
| POST | `/vehicles/:id/status` | `truck.edit` |
| GET | `/summary` | `truck.view` |

Vehicle lists sort out-of-service trucks first.

### InspectFlow — `/inspect`
| Method | Path | Permission |
|---|---|---|
| GET | `/dvir` | `dvir.view` (own only without `dvir.view_all`) |
| GET | `/dvir/:id` | `dvir.view` |
| POST | `/dvir` | `dvir.create` + `dvir.submit` |
| POST | `/dvir/:id/void` | `dvir.void` |

`POST /dvir` body: `truckId`, `odometer`, `overallStatus`, `items[]`,
optional `notes`, `idempotencyKey`, `saveAsDraft`. Each item needs `key`,
`label`, `result` (`PASS` / `DEFECTIVE` / `NA`); a `DEFECTIVE` item must
carry `notes` and may carry `priority` and `fileIds`.

Returns **201** for a new DVIR, **200** when an `idempotencyKey` matches an
existing one (an offline retry), so clients can retry safely.

### RepairFlow — `/repair`
| Method | Path | Permission |
|---|---|---|
| GET | `/work-orders` | `workorder.view` |
| GET | `/work-orders/:id` | `workorder.view` |
| POST | `/work-orders` | `workorder.create` |
| POST | `/work-orders/:id/claim` | `workorder.claim` |
| POST | `/work-orders/:id/assign` | `workorder.assign` |
| PATCH | `/work-orders/:id` | `workorder.edit` |
| POST | `/work-orders/:id/complete` | `workorder.complete` |
| POST | `/work-orders/:id/approve` | `workorder.approve` |
| POST | `/work-orders/:id/return` | `workorder.approve` |

`complete` moves the order to `WAITING_FOR_APPROVAL` and the truck to
`READY_FOR_RELEASE`. Only `approve` with `releaseTruck: true` returns the
truck to service, and only if it has no other open work.

### AssetVault — `/assets`
`GET /trucks/:id/history` — chronological events plus open defects, open work
orders, current odometer, last inspection, last oil change, last tire
replacement and last major repair.

### NotifyCore — `/notify`
`GET /` (adds `meta.unread`), `POST /:id/read`, `POST /read-all`. A user can
only ever see and modify their own notifications.

### AdminCore — `/admin`
`GET|POST /users`, `POST /users/:id/deactivate`, `GET /audit-logs`.

## Versioning

The path carries the major version. Breaking changes ship as `/api/v2` with a
transition period during which both are served; additive changes go into `v1`
without a version bump.
