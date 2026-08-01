import { db as defaultDb, type ExpenseDb } from '@/db/db';
import * as accountsRepo from '@/db/repositories/accounts';
import { loadContext } from './categorize';
import { categorize } from '@/domain/categorize/engine';
import { normalizeMerchant, displayMerchantName } from '@/domain/merchant/normalize';
import { makeDedupKey } from '@/domain/dedup/key';
import type { Transaction } from '@/domain/types';
import { newId, now } from '@/lib/id';

/**
 * Load a realistic demo dataset.
 *
 * The generator lives under src/test and is imported dynamically so it is
 * code-split out of the main bundle — nobody who never presses this button
 * downloads fourteen months of fake transactions.
 *
 * The stream ends at the current month so the dashboard, budgets and recurring
 * detection all have live data to work with rather than a stale window.
 */
export async function loadSampleData(database: ExpenseDb = defaultDb): Promise<number> {
  const { generateStream } = await import('@/test/fixtures/generate');

  const today = new Date();
  const monthIndex = today.getFullYear() * 12 + today.getMonth();
  const startIndex = monthIndex - 13;

  const data = generateStream(20260401, {
    startYear: Math.floor(startIndex / 12),
    startMonth: (startIndex % 12) + 1,
    months: 14,
  });

  const account = await accountsRepo.create(
    { name: 'Sample Checking', institution: 'Demo', type: 'checking' },
    database,
  );
  const ctx = await loadContext(database);
  const timestamp = now();

  // Number repeats of the same (date, amount, description) triple so two
  // genuine identical charges on one day both survive the unique index.
  const ordinals = new Map<string, number>();

  const rows: Transaction[] = data.transactions
    .filter((t) => t.postedDate <= `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-31`)
    .map((t) => {
      const merchantKey = normalizeMerchant(t.description);
      const decision = categorize(
        {
          descriptionRaw: t.description,
          merchantKey,
          amountMinor: t.amountMinor,
          accountId: account.id,
        },
        ctx.rules,
        ctx.history,
      );

      const baseKey = makeDedupKey(t.postedDate, t.amountMinor, t.description, 0).slice(0, -2);
      const ordinal = ordinals.get(baseKey) ?? 0;
      ordinals.set(baseKey, ordinal + 1);

      return {
        id: newId(),
        accountId: account.id,
        postedDate: t.postedDate,
        amountMinor: t.amountMinor,
        currency: 'USD',
        descriptionRaw: t.description,
        merchantKey,
        merchantName: merchantKey ? displayMerchantName(merchantKey) : t.description,
        categoryId: decision.categoryId,
        categorySource: decision.source,
        categoryRuleId: decision.ruleId,
        source: 'import' as const,
        dedupKey: makeDedupKey(t.postedDate, t.amountMinor, t.description, ordinal),
        createdAt: timestamp,
        updatedAt: timestamp,
      };
    });

  await database.transactions.bulkAdd(rows);
  return rows.length;
}
