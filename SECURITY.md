# Security

## Authentication

- Passwords hashed with bcrypt, cost 12. Plaintext is never stored or logged.
- Policy: at least 12 characters with upper case, lower case and a digit,
  applied identically to every password-setting path.
- Access tokens are JWTs valid for 15 minutes. Refresh tokens are opaque
  random values; only a SHA-256 hash is stored, so a database leak cannot be
  replayed.
- Refresh rotates: presenting a refresh token revokes it and issues a new
  one. A replayed token is rejected.
- Five failed sign-ins lock an account for 15 minutes.
- Password reset tokens are single-use, stored hashed, and expire after 60
  minutes. A successful reset revokes every existing session.
- Unknown emails and wrong passwords return an identical response, and
  `forgot-password` always responds the same way, so neither enumerates
  accounts.

## Authorization

Two independent layers:

1. **Permission** — `requirePermission()` checks the caller's live
   permissions, reloaded from the database on every request so revocation is
   immediate.
2. **Tenant** — the company comes from the authenticated user only. An ID
   supplied by a client is never trusted: `GET /fleet/vehicles/:id` refuses
   any truck outside the caller's company, returning `404` so IDs cannot be
   probed.

Additional record-level rules: a driver sees only their own DVIRs without
`dvir.view_all`; a work order assigned to one mechanic rejects edits from
another; approval requires `workorder.approve`, which mechanics do not hold.

Each of these is covered by a test that asserts the server refuses, not that
a button is hidden.

## Input validation

Every request body, query and path payload is parsed by a Zod schema before
a handler runs, and the parsed value replaces the raw input. Bodies are
capped at 1 MB. Prisma parameterises all SQL; the one raw statement in the
codebase is a fixed `TRUNCATE` in the test harness with no interpolation.

## Transport and headers

Helmet sets the standard protective headers and a content security policy.
CORS is restricted to the configured `WEB_ORIGIN` allowlist. Authentication
is by bearer token rather than cookies, so CSRF does not apply; should
cookie auth ever be added, CSRF tokens must be added with it. Terminate TLS
at the load balancer and enable HSTS.

## Abuse protection

Three tiers of rate limiting: 300 requests/minute per IP across the API, 60
for creating records, and 10 per 15 minutes on credential endpoints (only
failures count). Combined with account lockout this covers credential
stuffing and scripted abuse without a CAPTCHA; add one at the login form if
distributed attacks appear. Every submission is validated server-side
regardless.

Note the current limiter is in-process — it is per instance. Move it to the
Redis store before running more than one API replica.

## Secrets

All secrets come from the environment; none are committed. `.env` is
git-ignored and `.env.example` carries placeholders only. Startup validates
that the JWT secrets are at least 32 characters, and production refuses to
boot if they still contain a placeholder value.

## Audit trail

Sign-ins and failures, user and role changes, truck creation, status changes
and releases, DVIR submissions and voids, defect creation, and every work
order transition are recorded with actor, company, object, IP and timestamp.
Audit writes share the transaction of the change they describe. Passwords and
tokens are never written to an audit record, and the logger redacts
`authorization`, `cookie` and password fields.

## Known gaps

- File upload handlers are not implemented; when they are, they must enforce
  MIME allowlisting, the size cap, and company ownership on every read.
- Rate limiting is in-process (see above).
- No automated dependency scanning in CI yet.
