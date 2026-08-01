import { db as defaultDb, type ExpenseDb } from '@/db/db';
import { detectRecurring, mergeWithExisting, monthlyEquivalent } from '@/domain/recurring/detect';
import { DEFAULT_RECURRING_SETTINGS, type RecurringSeries, type Uuid } from '@/domain/types';
import { todayIso } from '@/domain/dates';
import { now } from '@/lib/id';

/**
 * Re-scan for recurring charges and merge the result with what is stored.
 *
 * Runs after every import and on demand. Cheap for a few thousand rows; the
 * detection function itself takes plain arrays and touches no storage, so if a
 * database ever gets big enough to matter it moves into a Worker unchanged.
 */
export async function rescan(database: ExpenseDb = defaultDb): Promise<RecurringSeries[]> {
  const [transactions, existing, settings, categories] = await Promise.all([
    database.transactions.toArray(),
    database.recurring.toArray(),
    database.settings.get('singleton'),
    database.categories.toArray(),
  ]);

  const transferCategoryIds = new Set(
    categories.filter((c) => c.kind === 'transfer').map((c) => c.id),
  );

  const detected = detectRecurring(transactions, {
    today: todayIso(),
    transferCategoryIds,
    ...(settings?.recurring ?? DEFAULT_RECURRING_SETTINGS),
  });

  const { upserts, removedIds } = mergeWithExisting(detected, existing);
  const timestamp = now();

  await database.transaction('rw', database.recurring, database.transactions, async () => {
    if (removedIds.length > 0) await database.recurring.bulkDelete(removedIds);
    if (upserts.length > 0) await database.recurring.bulkPut(upserts);

    // Stamp membership onto the transactions so a row can show "Recurring".
    const memberOf = new Map<Uuid, Uuid>();
    for (const series of upserts) {
      for (const txnId of series.memberTxnIds) memberOf.set(txnId, series.id);
    }
    for (const t of transactions) {
      const seriesId = memberOf.get(t.id);
      if (t.recurringSeriesId === seriesId) continue;
      await database.transactions.update(t.id, { recurringSeriesId: seriesId, updatedAt: timestamp });
    }
  });

  return upserts;
}

export async function list(database: ExpenseDb = defaultDb): Promise<RecurringSeries[]> {
  const rows = await database.recurring.toArray();
  return rows.sort((a, b) => {
    if (a.userState === 'rejected' && b.userState !== 'rejected') return 1;
    if (b.userState === 'rejected' && a.userState !== 'rejected') return -1;
    return (a.nextExpectedDate ?? '9999').localeCompare(b.nextExpectedDate ?? '9999');
  });
}

export async function setUserState(
  id: Uuid,
  userState: RecurringSeries['userState'],
  database: ExpenseDb = defaultDb,
): Promise<void> {
  await database.recurring.update(id, { userState, updatedAt: now() });
}

export async function update(
  id: Uuid,
  changes: Partial<RecurringSeries>,
  database: ExpenseDb = defaultDb,
): Promise<void> {
  await database.recurring.update(id, { ...changes, updatedAt: now() });
}

export interface RecurringSummary {
  subscriptions: RecurringSeries[];
  bills: RecurringSeries[];
  income: RecurringSeries[];
  rejected: RecurringSeries[];
  /** Monthly-equivalent total of active subscriptions. */
  subscriptionMonthlyMinor: number;
  /** Charges expected in the next 14 days. */
  upcoming: RecurringSeries[];
}

export function summarize(series: readonly RecurringSeries[], today = todayIso()): RecurringSummary {
  const visible = series.filter((s) => s.userState !== 'rejected' && s.confidence >= 0.35);

  // Ended series stay listed rather than disappearing. Someone importing a
  // statement a few months old would otherwise see an empty page and conclude
  // detection had failed, when in fact every series simply looks stale. The
  // cards label them, and active ones sort first.
  const byRecency = (a: RecurringSeries, b: RecurringSeries) => {
    const rank = (s: RecurringSeries) => (s.status === 'active' ? 0 : s.status === 'lapsed' ? 1 : 2);
    return rank(a) - rank(b) || b.lastSeen.localeCompare(a.lastSeen);
  };

  const subscriptions = visible.filter((s) => s.isSubscription).sort(byRecency);
  const income = visible.filter((s) => s.typicalAmountMinor > 0).sort(byRecency);
  const bills = visible
    .filter((s) => !s.isSubscription && s.typicalAmountMinor < 0)
    .sort(byRecency);

  const horizon = new Date(Date.UTC(
    Number(today.slice(0, 4)),
    Number(today.slice(5, 7)) - 1,
    Number(today.slice(8, 10)) + 14,
  ))
    .toISOString()
    .slice(0, 10);

  return {
    subscriptions,
    bills,
    income,
    rejected: series.filter((s) => s.userState === 'rejected'),
    // Only charges still running count toward what you are paying each month.
    subscriptionMonthlyMinor: monthlyEquivalent(subscriptions.filter((s) => s.status !== 'ended')),
    upcoming: visible
      .filter((s) => s.nextExpectedDate && s.nextExpectedDate >= today && s.nextExpectedDate <= horizon)
      .sort((a, b) => (a.nextExpectedDate ?? '').localeCompare(b.nextExpectedDate ?? '')),
  };
}
