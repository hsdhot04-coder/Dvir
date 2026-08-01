# Plaid — why there is no code here

This directory is intentionally empty of implementation. It documents what
"Plaid-ready" actually means for this app, so the promise is not mistaken for a
feature that already works.

## Navy Federal has no public consumer API

There is no endpoint to "link" a Navy Federal account directly. The only two
routes to your transactions are:

1. **Files you export from NFCU online banking** — CSV or QFX. This is what the
   app supports today. It works with zero third parties and nothing leaves your
   device.
2. **A bank aggregator** such as Plaid, which reaches NFCU through OAuth or
   screen scraping. Coverage exists but breaks periodically, and it is outside
   your control when it does.

## Plaid cannot work in a serverless browser app

This is not a matter of effort. Four hard blockers:

- `/link/token/create` and `/item/public_token/exchange` require your Plaid
  `client_id` and `secret`. Anything shipped in a browser bundle is readable by
  anyone who opens devtools — they could then create Items billed to your
  account and read them. Plaid's CORS policy also blocks direct browser calls,
  so it does not merely leak credentials; it does not function.
- `/transactions/sync` is designed around webhooks (`SYNC_UPDATES_AVAILABLE`),
  which need a publicly reachable HTTPS endpoint. A browser has none.
- Plaid Link (the widget) does run in the browser, but it needs a `link_token`
  minted server-side and returns a `public_token` that must be exchanged
  server-side for an `access_token`.
- Production access requires an approved Plaid application and is billed per
  linked Item per month after the free tier.

## What "Plaid-ready" means concretely

The architecture is arranged so that adding Plaid is *adding a provider plus a
server*, not a refactor of the import pipeline:

- `src/providers/types.ts` defines `TransactionProvider`. A `PlaidProvider`
  would implement the same interface with
  `{ mode: 'sync', stableIds: true, supportsIncrementalSync: true, requiresNetwork: true }`.
- `PullResult.removedExternalIds` already exists on the type. Plaid's
  `/transactions/sync` reports removals; file imports never do. Having the field
  now means adding Plaid does not become a breaking change to the pipeline.
- Providers never write to the database. Dedup, categorisation and commit are
  the app's job, so a sync provider reuses all of it unchanged.

A future implementation would additionally need:

- A small backend exposing exactly three routes: mint a link token, exchange a
  public token, and sync transactions from a cursor. It could be a local
  companion process, a single serverless function, or a self-hosted container.
- Encrypted at-rest storage for the `access_token` **on that server**. Never in
  IndexedDB — anything there is readable by any script that runs on this origin.
- A settings entry for that server's base URL.
- A mapping from Plaid's `personal_finance_category` onto local categories,
  feeding `TransactionDraft.categoryHint`.

## The part that is a product decision, not a technical one

The moment Plaid is added, **"nothing leaves your device" stops being true.**
Your transaction history would flow through Plaid's servers and through whatever
backend you stand up. That is a real trade for automatic sync, and it is a choice
to make deliberately rather than something to slide in behind an integration.

File import works today, costs nothing, and involves no third party.
