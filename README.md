# Expense Tracker

A local-first expense tracker: log what you spend, import statements from your
bank, see where the money goes, find the subscriptions you forgot about, set
budgets, and track what you are actually worth.

**Everything stays in your browser.** There is no server, no account, and no
third party. That is a real trade — see [Your data](#your-data-please-read).

## Put it on your phone

The app is a PWA, so it installs from the browser — there is no app store
listing and nothing to sign into.

1. Open the site in your phone's browser.
2. **iPhone (Safari):** Share → *Add to Home Screen*.
   **Android (Chrome):** ⋮ → *Add to Home screen* / *Install app*.
3. Launch it from the icon. It runs full screen and works offline.

**Install it rather than bookmarking it, and export backups.** Safari clears
script-writable storage for sites you have not opened in about a week — unless
the site is on your home screen. Everything you enter lives in that one browser
on that one device.

Two ways to get it onto a phone:

- **GitHub Pages** — pushing to the app's branch builds and publishes it
  (`.github/workflows/pages.yml`). This is the real PWA: installable, offline,
  service worker and all. GitHub only serves Pages from a **public** repository
  unless the account is on a paid plan, so a private repo has to be made public
  first or the deploy step fails.
- **One HTML file** — `npm run build:single` folds the entire app into a single
  self-contained page with no service worker, no code splitting and hash routes,
  for hosts that serve one file under a content-security policy that blocks
  external requests. `npm run check:single` drives that build in a real browser
  under such a policy, because a missed external reference is invisible in the
  normal build and renders a blank page there.

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # 460 unit + integration tests
npm run e2e        # real-browser smoke run, 56 checks across two builds
npm run build      # production build
```

---

## About Navy Federal

**Navy Federal has no public API.** No app can connect to an NFCU account
directly without going through a bank aggregator. There are exactly two routes
to your transactions, and this app takes the first:

1. **Files you export from online banking** — CSV or QFX. Works today, costs
   nothing, involves nobody else. This is what the Import screen does.
2. **An aggregator like Plaid**, which reaches NFCU over OAuth or screen
   scraping. Not implemented, and it cannot be: Plaid needs a server. The
   reasoning is written up in [`src/providers/plaid/README.md`](src/providers/plaid/README.md),
   including exactly what adding it would take and what it would cost you in
   privacy.

**Prefer QFX over CSV where NFCU offers it.** QFX carries a stable id on every
transaction, which makes duplicate detection exact rather than a best guess, and
it fills in your account details automatically.

### Importing

Drop a file on the Import screen. The app will:

- work out which column is which, from both the header text and the shape of the
  values — there is no hardcoded NFCU schema, because their columns differ by
  account type and change over time;
- **ask you** rather than guess when it genuinely cannot tell: an ambiguous date
  format, or a sign convention that looks inverted;
- show you a live preview of the first rows exactly as they would be stored;
- remember the mapping, so the next file of the same shape needs three taps.

Re-importing an overlapping statement is safe. Importing the very same file twice
does nothing at all. NFCU's export windows are short, so you will do this a lot,
and the deduplication is built around that.

---

## Your data (please read)

Everything lives in IndexedDB in this browser, on this device. Nothing is
uploaded. That is the point — and it has consequences worth knowing:

- **Browser storage is evictable.** Safari deletes script-writable storage for
  sites you have not opened in about a week, *unless the app is installed to your
  home screen*. Chrome can evict under storage pressure. "Clear browsing data"
  wipes it everywhere, instantly, with no recovery.
- **So: install it to your home screen, and export backups.** Settings → Export a
  backup writes a single JSON file with everything in it. The app nags you if it
  has been a month.
- **It is not encrypted.** Anyone with your unlocked device, or your browser
  profile directory, can read it. The app ships no third-party scripts and
  renders no user-supplied HTML precisely to keep that surface at zero.
- **No sync.** Two devices means two separate datasets; export/import is a
  manual, point-in-time migration.

---

## What it does

| | |
|---|---|
| **Log expenses** | Amount-first entry designed for standing at a register. Today/Yesterday in one tap, recents-first category grid, merchant autocomplete. |
| **Import** | CSV and OFX/QFX, with column mapping, four-tier deduplication, per-import undo, and reusable profiles. |
| **Dashboard** | Monthly spend with a month-over-month delta, a six-month trend, a ranked category breakdown, and top merchants. |
| **Reports** | Any date range, and a cash-flow Sankey from income sources through categories to what was left over. Every figure matches the dashboard for the same month. |
| **Recurring** | Finds charges that repeat, tells subscriptions from bills, predicts the next date, and flags price rises. |
| **Budgets** | Per-category monthly limits with effective dating, optional rollover, and a projected month-end pace. |
| **Accounts** | Manual balances with history, and net worth over time. Liabilities subtract; gaps stay gaps. |
| **Goals** | Save up to an amount or pay a balance down, tracked against real account balances. |
| **Investments** | Holdings with fractional shares, valued at prices you enter. No live quotes — see below. |

### Things it deliberately does not do

- **It cannot cancel a subscription.** It can only show you what you are paying
  for. Anything claiming otherwise needs your bank credentials.
- **It is not a reconciliation system.** It does not check its totals against
  your real balance. If a row fails to parse it is reported, loudly, in the
  import summary — but the app cannot know what it never saw.
- **Auto-categorisation and recurrence detection are heuristics.** They will be
  wrong sometimes, and every number derived from them inherits that. Both are
  always one tap from a correction.
- **One currency per account.** Foreign-currency transactions are out of scope,
  and net worth totals only accounts in the app's currency — it names the ones
  it left out rather than converting at a rate it does not have.
- **It does not fetch stock prices.** No network means every price is one you
  typed. Nothing here is called "market value", every figure is dated, and no
  return is shown at all unless every holding has a cost basis.
- **Balances are self-reported and lag.** Update three of six accounts and the
  chart still draws a confident line across all six. It carries the last reading
  forward, dashes the line once anything is over 45 days old, and names the
  accounts it has nothing for.

---

## How it is built

React + TypeScript + Vite, Tailwind v4, Dexie over IndexedDB. No backend.

**Dexie is the state manager.** With no server there is no cache to invalidate,
so `useLiveQuery` reads straight from IndexedDB and every screen updates on any
write. That removes a whole layer a client/server app would need.

Two representation decisions everything else depends on:

- **Money is signed integer minor units.** `parseFloat('12.34') * 100` is
  `1233.9999999999998`, so parsing never touches floating point. Negative means
  money out, matching your statement.
- **Dates are timezone-free `'YYYY-MM-DD'` strings.** A charge posted on the 15th
  posted on the 15th everywhere. The date suite runs three times in CI under
  UTC, `America/New_York` and `Pacific/Kiritimati` to prove no day can shift.

```
src/
  domain/      pure logic — no React, no Dexie, no DOM (enforced by an eslint rule)
               money · dates · merchant · categorize · recurring · budget
               analytics · dedup
  db/          Dexie schema, migrations, repositories
  providers/   csv/ ofx/ — the TransactionProvider interface, and plaid/README.md
  import/      the pipeline: normalise → dedup → categorise → commit
  routes/      dashboard · transactions · reports · accounts · budgets · goals
               investments · recurring · import · settings
  backup/      JSON export and restore
```

Keeping `domain/` pure is what makes the interesting logic — dedup, cadence
detection, budget maths — testable without a browser, and it is where most of the
460 tests live.

### The sign of a debt

`balanceMinor` is **always the positive number the statement shows**. A card with
$1,200 owed stores `+120000`; a $240,000 mortgage stores `+24000000`. Exactly one
function — `netWorthContribution()` in `domain/accounts.ts` — turns that into a
signed contribution, and nothing else in the app may negate a balance.

Storing debts negative looks tidier right up until someone enters a card balance
the way it appears on their statement. Then net worth **rises as their debt
grows**, with no visible symptom until the number is badly wrong.

### Charts

Hand-rolled SVG rather than a charting library. The category breakdown is
**ranked bars with direct labels, not a donut**: there are more categories than
any palette can keep distinguishable, so a donut would need a cycled hue per
slice — exactly the case where two slices become identical to a colourblind
reader. Here identity comes from the label, never from colour alone. The two
series colours were validated for colour-vision separation and contrast against
both the light and dark surfaces.

The cash-flow **Sankey** on Reports is the one place with more than two hues, and
it is legal only because of a constraint the code enforces. Running the project's
validator over the eight-slot palette against these surfaces: pairs that are
*adjacent* in the palette pass (worst CVD ΔE 9.1 light, 8.4 dark); *arbitrary*
pairs fail badly (green vs orange ΔE 3.2). So the expense column stacks in
palette-slot order and **is never sorted by value** — every pair of bands a reader
physically compares is an adjacent pair. `cashflow.ts` says so in a comment and
`sankey.test.ts` asserts it, because breaking it has no visible symptom.

Two consequences of taking proportionality seriously: band heights have **no
minimum-height clamp** (a clamp would draw a small category larger than it is), so
anything under 1.5% of the total folds into a labelled "Other" band *before*
layout, and the caption says how many categories went in. And because three of
the eight light-mode slots sit under 3:1 contrast, the **table view is mandatory
relief, not a fallback** — it is also the default below 640px, where the diagram's
labels cannot fit.

---

## Testing

```bash
npm test           # everything
npm run test:tz    # the date suite under three timezones
npm run e2e        # real-browser smoke run (builds, serves, drives the UI)
```

The highest-value tests are the integration ones in `src/import/pipeline.test.ts`:
a generated CSV goes through the real provider, the real dedup stage and the real
commit into a real (fake-indexeddb backed) database, and the assertions run on
what comes out — including that re-importing changes nothing, that undo allows a
clean re-import, and that the dashboard's headline figure always equals the sum
of the bars beneath it.

Fixtures come from a seeded generator (`src/test/fixtures/generate.ts`) that
emits one realistic transaction stream and serialises it several different ways:
two differently-named checking layouts, a credit card with inverted signs, a file
with preamble rows, one with ambiguous dates, OFX 1.x SGML, OFX 2.x XML, and a
Windows-1252 file. Same data, many shapes — which is how you tell detection from
a hardcoded schema.

> Those NFCU layouts are **hypothetical**; a real Navy Federal export has not been
> seen. When you have one, add it (with amounts scrubbed) as a fixture and check
> the detector against reality. The mapping UI exists precisely because the guess
> will be wrong in some detail.
