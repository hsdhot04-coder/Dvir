# DVIR Fleet — Sample Demo

**SAMPLE DEMO — FOR PRESENTATION PURPOSES ONLY.** A polished, fully clickable
prototype of a fleet DVIR (Driver Vehicle Inspection Report) application for
**Demo Transportation**, showing the complete
*driver → DVIR → defect → work order → mechanic → repair → driver notified*
workflow. All data is fictional and lives in the browser (localStorage) — there
is no backend, no real authentication, and nothing leaves the device.

## 1. How to run

```bash
npm install
npm run dev        # http://localhost:5173
```

Production build & preview:

```bash
npm run build
npm run preview    # http://localhost:4173
```

Optional automated click-through of the whole demo flow (uses Playwright):

```bash
node scripts/e2e-demo.mjs   # expects `npm run preview` running on :4173
```

## 2. Demo login

- Pick a role card on the start screen.
- **Name:** any demo name (defaults are pre-filled).
- **Password:** `demo` — anything else shows the hint. This is demo-only
  authentication; production sign-in belongs to AccessCore (see §6).

## 3. Demo roles

| Role | Default user | Theme | What they do |
|---|---|---|---|
| Driver | John Driver | Green | Walk-around DVIR, report defects with photos, messages, training |
| Mechanic | Mike Mechanic | Blue | Review DVIRs, assign & complete work orders, training |
| Manager (preview) | Sarah Manager | Violet | Fleet overview, out-of-service trucks, truck history |

## 4. Main features demonstrated

- 7-step walk-around inspection ordered as one loop around the truck
  (odometer → lights → brakes → tires → coupling → safety → overall), with
  large No Defects / Defective / N/A controls, required-item validation,
  defect notes, priority and simulated photo upload.
- Review & Submit with Save-as-Draft, success screen, and automatic work-order
  creation when a defect is reported.
- Mechanic dashboard with pending/in-progress/completed stats, filterable
  inspection list, DVIR detail with defect photos, Reject / Assign to Me,
  work order editing and a completion flow that notifies the driver.
- Driver messages with unread badge and full repair record.
- Truck history timeline (DVIR → defect → work order → repair → completed →
  driver notified) plus maintenance history.
- Truck status lifecycle: Ready → Needs Review → In Repair →
  Ready for Release, plus Out of Service surfaced in red at the top of the
  mechanic and manager dashboards.
- Training hub with mock video player, auto-completion at 100%, progress
  tracking, and Company Updates with "I have read this" acknowledgements.
- Reset Demo (More menu) restores the original seed data so the
  demonstration can be replayed.

The exact scripted client demo: Driver login → New DVIR → mark **Tires
Defective** → add sample tire photo → "Low tread on front driver side tire."
→ Submit → log out → Mechanic login → open the pending DVIR → Assign to Me →
fill work order → Complete & Submit → log out → Driver login → Messages shows
**Vehicle Repair Completed** → open Truck History to see the full timeline.

## 5. Project structure

```
src/
  components/   Reusable UI (Button, Card, badges, Modal, ProgressBar,
                PhotoUploader, Timeline, nav shell, cards)
  config/       branding.ts — white-label config (company, app name, role
                colors, module flags)
  data/         Seed demo data, inspection step definitions, sample photos
  pages/        Screens by area: driver/, mechanic/, manager/, shared/
  services/     api.ts — future backend module & endpoint map
  store/        DemoContext.tsx — all demo "backend" behavior
  types/        Shared TypeScript models
  utils/        Date formatting, ids
```

## 6. Replacing the mock services with real APIs

All state changes go through `DemoContext`, whose actions are grouped by the
future backend module that will own them (`src/services/api.ts`):

| Store group | Module | Endpoint |
|---|---|---|
| `access` | AccessCore | `/api/v1/access` |
| `inspect` | InspectFlow | `/api/v1/inspect` |
| `repair` | RepairFlow | `/api/v1/repair` |
| `notify` | NotifyCore | `/api/v1/notify` |
| `training` | TrainingHub | `/api/v1/training` |
| `policy` | PolicyCenter | `/api/v1/policy` |
| trucks/events | FleetCore | `/api/v1/fleet` |
| photos | AssetVault | `/api/v1/assets` |

Screens only call these grouped actions, so going live means swapping each
group's local implementation for a fetch/React-Query client against the
matching endpoint — no screen changes. ReportCore and AdminCore
(`/api/v1/report`, `/api/v1/admin`) are reserved for reporting and
white-label administration.

## 7. From demo to production

- **Backend & database** for fleets, inspections, work orders, messages and
  training records (the modules above), with multi-tenant company accounts.
- **Real authentication/authorization** (SSO, per-role permissions, driver
  PIN/mobile login) replacing the `demo` password.
- **Real photo upload** with camera capture, storage and retention policies.
- **Push/SMS/email notifications** replacing the simulated driver message.
- **Compliance**: FMCSA DVIR record retention, signatures, audit trail,
  time-zone-correct records.
- **White-labeling** driven by `src/config/branding.ts` served per customer
  (name, logo, colors, terminology, enabled modules).
- Offline support for drivers in the field, reporting/analytics (ReportCore),
  and admin tooling (AdminCore).
