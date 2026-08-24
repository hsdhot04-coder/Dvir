# DVIR — Driver Vehicle Inspection Reports

A local-first PWA for a small fleet: **drivers** fill out their pre-trip and
post-trip DVIRs on a phone, and **mechanics** work the repair tickets those
reports open — resolve each defect, certify the fix, and hand the unit back.
The classic three-signature paper flow, kept intact:

```
Driver files a DVIR
  ├─ no defects  → report stored as Satisfactory. Done.            (signature 1)
  └─ defects     → a repair ticket opens for the shop              (signature 1)
Mechanic resolves EVERY defect (repaired / no repair needed),
certifies the vehicle safe, ticket → completed                     (signature 2)
Driver reviews the repairs before the next trip, ticket → closed   (signature 3)
```

## What's in the app

- **Home** — fleet at a glance: in service / defects open / out of service,
  repairs waiting on a driver's review signature, recent DVIRs.
- **DVIRs** (driver side) — a three-step form: pick the unit (tractor +
  optional trailer), walk the FMCSA §396.11-style checklist (everything
  defaults to OK — a clean inspection is three taps via the
  *"No defects — condition satisfactory"* shortcut), sign and submit.
  Submitted reports are immutable, like the paper form; a mistake is corrected
  by filing a new report.
- **Tickets** (mechanic side) — the open queue sorts out-of-service units
  first, then oldest. Each defect carries the driver's note and takes a
  *Repaired* / *No repair needed* call with a work note. The mechanic can tag
  the vehicle out of service while it's in the shop; certifying releases it.
- **Vehicles** — tractors, straight trucks and trailers; archive rather than
  delete, because old reports keep pointing at them.
- **Settings** — driver/mechanic names (prefill the signature panels), theme,
  JSON backup export/import, demo data, and a wipe.

## What this app is NOT

- **Not a compliance system.** The checklist mirrors the §396.11 item list and
  the flow mirrors the regulation's signatures, but there is no retention
  policy, no PDF output, no audit trail beyond the records themselves. Treat it
  as a working tool / demo, not as your DOT records system.
- **Not multi-device.** There is no server. Driver and mechanic share the same
  browser's IndexedDB — one shared device (a shop tablet), or move data between
  devices with **Settings → Export/Import backup**. That file is also your only
  backup: browser storage can be evicted, and the app nags accordingly.

## Design rules (load-bearing)

- **Dates are `'YYYY-MM-DD'` strings**, never `Date` objects or epoch days.
  Drivers cross timezones for a living; civil-date strings can't shift a day.
  The date suite runs under three timezones (`npm run test:tz`). Epoch millis
  appear only in audit fields and signature timestamps.
- **`src/domain/` is pure** — no React, no Dexie, no DOM (enforced by eslint).
  The checklist catalog, draft validation, and every ticket state transition
  live there with their tests.
- **Checklist items have stable slug ids** (`'brakes-service'`). Stored reports
  and backups reference items by id; unknown ids from a future catalog render
  as "Unknown item" instead of crashing.
- **Ticket transitions throw on illegal moves** (certify with unresolved
  defects, review an open ticket, edit a completed one). Repositories are
  thin load → transition → put wrappers and catch nothing.
- **Defects are embedded arrays** on their inspection/ticket rows — written
  once at submit, edited as one unit on one screen. No join table.
- **`dangerouslySetInnerHTML` is banned** (eslint): IndexedDB holds the
  records in plaintext, so the XSS surface stays at zero, backed by a strict
  CSP in `index.html`.
- **The out-of-service flag is the queue priority.** There is deliberately no
  separate priority enum.

## Develop

```bash
npm install
npm run dev        # vite dev server
npm test           # vitest (domain + db + backup)
npm run test:tz    # date suite under UTC, New York, Kiritimati
npm run typecheck
npm run lint
npm run e2e        # builds, serves, drives Chromium through the whole flow
npm run build:single && npm run check:single   # one-file build for CSP hosts
```

## Deploy

`.github/workflows/pages.yml` deploys whatever branch it names to GitHub
Pages. It currently deploys the expense-tracker branch; to put **this** app on
the Pages site instead, change its trigger to this branch:

```yaml
on:
  push:
    branches: [claude/dvir-mechanic-app-kk4d6h]
```

The workflow builds with `APP_BASE=/<repo>/` so the router, manifest and
service worker all agree on the subpath, and copies `index.html` to `404.html`
for SPA deep links. `npm run build:single` produces `dist-single/app.html`, a
single self-contained file (hash routing, no service worker) for hosts where
that's all you can paste.
