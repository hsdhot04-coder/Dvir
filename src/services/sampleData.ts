import { db as defaultDb, type ExpenseDb } from '@/db/db';
import * as accountsRepo from '@/db/repositories/accounts';
import * as balancesRepo from '@/db/repositories/balances';
import * as goalsRepo from '@/db/repositories/goals';
import * as holdingsRepo from '@/db/repositories/holdings';
import { loadContext } from './categorize';
import { categorize } from '@/domain/categorize/engine';
import { normalizeMerchant, displayMerchantName } from '@/domain/merchant/normalize';
import { makeDedupKey } from '@/domain/dedup/key';
import type { Transaction } from '@/domain/types';
import { newId, now } from '@/lib/id';
import { addMonthKey, monthEnd, monthKeyToday, todayIso } from '@/domain/dates';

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
  await seedWealth(account.id, database);
  return rows.length;
}

/**
 * Balances, a couple of goals and a small portfolio, so Accounts, Goals and
 * Investments open with something in them rather than three empty states.
 *
 * Balances are recorded at month ends going back a year so the net-worth chart
 * has a line to draw. They drift on a fixed pattern rather than randomly — the
 * demo should look the same every time it is loaded.
 */
async function seedWealth(checkingId: string, database: ExpenseDb): Promise<void> {
  const [savings, card, invest, car] = await Promise.all([
    accountsRepo.create({ name: 'Sample Savings', type: 'savings' }, database),
    accountsRepo.create({ name: 'Sample Credit Card', type: 'credit' }, database),
    accountsRepo.create({ name: 'Sample Brokerage', type: 'investment' }, database),
    accountsRepo.create({ name: 'Sample Car Loan', type: 'loan' }, database),
  ]);

  const preExisting = (await accountsRepo.list(database))
    .filter((a) => ![savings.id, card.id, invest.id, car.id, checkingId].includes(a.id))
    .map((a) => a.id);

  const thisMonth = monthKeyToday();
  for (let i = 12; i >= 0; i--) {
    const asOf = i === 0 ? todayIso() : monthEnd(addMonthKey(thisMonth, -i));
    const step = 12 - i;

    // Liability balances are POSITIVE here — the amount owed, exactly as a
    // statement shows it. netWorthContribution is the only place a sign flips.
    const readings: Array<[string, number]> = [
      // Every account gets a reading, including the one seeded at first boot —
      // a demo that opens with a "not in this total" warning teaches the wrong
      // thing about what the app does when it IS fully filled in.
      ...preExisting.map((id) => [id, 150000 + step * 2500] as [string, number]),
      [checkingId, 380000 + step * 4000],
      [savings.id, 1250000 + step * 65000],
      [card.id, Math.max(0, 210000 - step * 12000)],
      [invest.id, 2400000 + step * 88000],
      [car.id, Math.max(0, 1480000 - step * 41000)],
    ];
    for (const [accountId, balanceMinor] of readings) {
      await balancesRepo.record({ accountId, asOf, balanceMinor }, database);
    }
  }

  await goalsRepo.create(
    {
      name: 'Emergency fund',
      kind: 'savings',
      targetMinor: 2400000,
      accountIds: [savings.id],
      targetDate: monthEnd(addMonthKey(thisMonth, 8)),
    },
    database,
  );
  await goalsRepo.create(
    {
      name: 'Pay off the car',
      kind: 'debt-payoff',
      targetMinor: 0,
      startingMinor: 1972000,
      accountIds: [car.id],
      targetDate: monthEnd(addMonthKey(thisMonth, 22)),
    },
    database,
  );

  const priceAsOf = todayIso();
  for (const [symbol, name, quantityMilli, priceMinor, costBasisMinor] of [
    ['VTI', 'Vanguard Total Market ETF', 62_000, 28450, 1_540_000],
    ['VXUS', 'Vanguard Total International', 41_500, 6320, 240_000],
    ['BND', 'Vanguard Total Bond', 30_000, 7280, 225_000],
  ] as const) {
    await holdingsRepo.create(
      { accountId: invest.id, symbol, name, quantityMilli, priceMinor, priceAsOf, costBasisMinor },
      database,
    );
  }
}
