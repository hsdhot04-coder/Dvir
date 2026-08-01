/**
 * End-to-end pipeline test: a real CSV file through parse, map, dedup,
 * categorise and commit, into a real (fake-indexeddb backed) database, then out
 * through the analytics the dashboard renders.
 *
 * These are the highest-value tests in the suite — they cover the seams between
 * layers that unit tests cannot.
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { ExpenseDb } from '@/db/db';
import { ensureSeeded } from '@/db/seed';
import * as rulesRepo from '@/db/repositories/rules';
import * as accountsRepo from '@/db/repositories/accounts';
import { csvProvider } from '@/providers/csv/provider';
import { buildPreview, commitImport, revertBatch, saveProfile } from './pipeline';
import { categoryBreakdown, summarizeMonth, topMerchants } from '@/domain/analytics/summary';
import { detectRecurring } from '@/domain/recurring/detect';
import { generateStream, toCsvCheckingA, toCsvRange } from '@/test/fixtures/generate';
import { monthKeyOf } from '@/domain/dates';
import type { ImportProfile } from '@/domain/types';

let db: ExpenseDb;
let accountId: string;
let counter = 0;

const data = generateStream();

function fileOf(content: string, name = 'nfcu.csv'): File {
  return new File([content], name, { type: 'text/csv' });
}

async function importCsv(content: string, name = 'nfcu.csv') {
  const file = fileOf(content, name);
  const inspected = await csvProvider.inspect(file);
  const profile = await saveProfile(inspected.proposedProfile, undefined, db);
  const pulled = await csvProvider.pull({ payload: { file, profile, accountId } });
  const preview = await buildPreview(pulled.drafts, pulled.errors, accountId, {}, db);
  const result = await commitImport(
    preview,
    { accountId, providerId: csvProvider.id, profileId: profile.id, fileName: name },
    db,
  );
  return { preview, result, profile: profile as ImportProfile };
}

beforeEach(async () => {
  db = new ExpenseDb(`pipeline-test-${counter++}`);
  await db.open();
  await ensureSeeded(db);
  await rulesRepo.ensureSeedRules(db);
  const account = await accountsRepo.create({ name: 'NFCU Checking' }, db);
  accountId = account.id;
});

afterEach(async () => {
  await db.delete();
});

describe('full import', () => {
  it('imports every row of a realistic statement', async () => {
    const { preview, result } = await importCsv(toCsvCheckingA(data));

    expect(preview.counts.errors).toBe(0);
    expect(preview.counts.parsed).toBe(data.transactions.length);
    expect(result.inserted).toBe(data.transactions.length);
    expect(await db.transactions.count()).toBe(data.transactions.length);
  });

  it('preserves signs, so income stays income', async () => {
    await importCsv(toCsvCheckingA(data));
    const rows = await db.transactions.toArray();
    const expectedOut = data.transactions.filter((t) => t.amountMinor < 0).length;
    expect(rows.filter((r) => r.amountMinor < 0)).toHaveLength(expectedOut);
    expect(rows.reduce((s, r) => s + r.amountMinor, 0)).toBe(
      data.transactions.reduce((s, t) => s + t.amountMinor, 0),
    );
  });

  it('is idempotent — re-importing the same file adds nothing', async () => {
    await importCsv(toCsvCheckingA(data));
    const after = await db.transactions.count();
    const second = await importCsv(toCsvCheckingA(data));
    expect(second.result.inserted).toBe(0);
    expect(second.result.skipped).toBe(data.transactions.length);
    expect(await db.transactions.count()).toBe(after);
  });

  it('adds only the new rows from an overlapping export', async () => {
    const months = [...new Set(data.transactions.map((t) => t.postedDate.slice(0, 7)))].sort();
    const mid = months[Math.floor(months.length / 2)]!;
    const late = months[months.length - 3]!;

    await importCsv(toCsvRange(data, '0000-00-00', `${mid}-31`), 'first.csv');
    const afterFirst = await db.transactions.count();

    const second = await importCsv(toCsvRange(data, `${mid}-01`, `${late}-31`), 'second.csv');
    expect(second.result.skipped).toBeGreaterThan(0);
    expect(await db.transactions.count()).toBe(afterFirst + second.result.inserted);

    // No row may appear twice.
    const keys = (await db.transactions.toArray()).map((t) => `${t.accountId}|${t.dedupKey}`);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('undoing an import removes its rows and allows a clean re-import', async () => {
    const { result } = await importCsv(toCsvCheckingA(data));
    const removed = await revertBatch(result.batch.id, db);
    expect(removed).toBe(result.inserted);
    expect(await db.transactions.count()).toBe(0);

    // Undo hard-deletes precisely so this works — a soft delete would leave the
    // dedup keys behind and every row would be skipped as a duplicate.
    const again = await importCsv(toCsvCheckingA(data));
    expect(again.result.inserted).toBe(data.transactions.length);
  });

  it('records a batch with counts and a date range', async () => {
    const { result } = await importCsv(toCsvCheckingA(data));
    const batch = await db.importBatches.get(result.batch.id);
    expect(batch?.rowsParsed).toBe(data.transactions.length);
    expect(batch?.dateRange?.from).toBe(data.transactions[0]!.postedDate);
    expect(batch?.errors).toEqual([]);
  });

  it('saves a reusable profile keyed by the header shape', async () => {
    await importCsv(toCsvCheckingA(data));
    const profiles = await db.importProfiles.toArray();
    expect(profiles).toHaveLength(1);
    expect(profiles[0]!.columns.postedDate).toBe('Date');
  });
});

describe('categorisation during import', () => {
  it('applies seeded rules to imported rows', async () => {
    await importCsv(toCsvCheckingA(data));
    const rows = await db.transactions.toArray();
    const categorised = rows.filter((r) => r.categorySource === 'rule');
    expect(categorised.length).toBeGreaterThan(0);

    const netflix = rows.find((r) => r.merchantKey === 'NETFLIX');
    expect(netflix?.categorySource).toBe('rule');
  });

  it('classifies card payments as transfers, not spending', async () => {
    await importCsv(toCsvCheckingA(data));
    const categories = await db.categories.toArray();
    const transferId = categories.find((c) => c.kind === 'transfer')!.id;
    const payments = (await db.transactions.toArray()).filter((t) =>
      t.descriptionRaw.includes('ONLINE PAYMENT THANK YOU'),
    );
    expect(payments.length).toBeGreaterThan(0);
    expect(payments.every((p) => p.categoryId === transferId)).toBe(true);
  });

  it('normalises messy descriptors into stable merchant keys', async () => {
    await importCsv(toCsvCheckingA(data));
    const keys = new Set((await db.transactions.toArray()).map((t) => t.merchantKey));
    expect(keys).toContain('BLUE BOTTLE COFFEE');
    expect(keys).toContain('CHIPOTLE');
    expect(keys).toContain('AMAZON');
    expect(keys).toContain('NETFLIX');
  });
});

describe('analytics over imported data', () => {
  /**
   * The dashboard reads categories from the database and passes them straight
   * into these functions, so this is exactly the path that renders the page.
   */
  it('reports a category breakdown for a month that has spending', async () => {
    await importCsv(toCsvCheckingA(data));
    const [categories, transactions] = await Promise.all([
      db.categories.toArray(),
      db.transactions.toArray(),
    ]);

    const month = monthKeyOf(data.transactions[Math.floor(data.transactions.length / 2)]!.postedDate);
    const summary = summarizeMonth(transactions, month, { categories });
    expect(summary.spentMinor).toBeGreaterThan(0);

    const breakdown = categoryBreakdown(transactions, month, { categories });
    expect(breakdown.length).toBeGreaterThan(0);
    // Whatever the summary says was spent must be visible in the breakdown,
    // otherwise the dashboard shows a total with nothing under it.
    expect(breakdown.reduce((s, r) => s + r.spentMinor, 0)).toBeGreaterThan(0);

    const merchants = topMerchants(transactions, { categories, month });
    expect(merchants.length).toBeGreaterThan(0);
  });

  it('keeps the breakdown total in step with the month total', async () => {
    await importCsv(toCsvCheckingA(data));
    const [categories, transactions] = await Promise.all([
      db.categories.toArray(),
      db.transactions.toArray(),
    ]);
    const month = monthKeyOf(data.transactions[Math.floor(data.transactions.length / 2)]!.postedDate);

    const summary = summarizeMonth(transactions, month, { categories });
    const breakdownTotal = categoryBreakdown(transactions, month, { categories }).reduce(
      (s, r) => s + r.spentMinor,
      0,
    );
    // Income categories are not in the breakdown, so the breakdown covers the
    // spend figure exactly.
    expect(breakdownTotal).toBe(summary.spentMinor);
  });

  it('finds the planted subscriptions', async () => {
    await importCsv(toCsvCheckingA(data));
    const transactions = await db.transactions.toArray();
    const today = data.transactions.at(-1)!.postedDate;
    const series = detectRecurring(transactions, { today, lookbackMonths: 24 });

    const keys = series.map((s) => s.merchantKey);
    for (const expected of ['NETFLIX', 'SPOTIFY', 'PLANET FITNESS']) {
      expect(keys).toContain(expected);
    }
    expect(series.find((s) => s.merchantKey === 'NETFLIX')?.priceChanges?.length).toBeGreaterThan(0);
  });
});
