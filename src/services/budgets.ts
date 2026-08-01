import { db as defaultDb, type ExpenseDb } from '@/db/db';
import { allBudgetProgress, alertsFor, type BudgetProgress } from '@/domain/budget/progress';
import { monthStart, monthEnd, monthKeyToday, todayIso } from '@/domain/dates';
import type { Alert, MonthKey } from '@/domain/types';
import { now } from '@/lib/id';

export interface MonthBudgets {
  progress: BudgetProgress[];
  totalLimitMinor: number;
  totalSpentMinor: number;
}

export async function loadMonthProgress(
  month: MonthKey,
  database: ExpenseDb = defaultDb,
): Promise<MonthBudgets> {
  const [budgets, categories, settings] = await Promise.all([
    database.budgets.toArray(),
    database.categories.toArray(),
    database.settings.get('singleton'),
  ]);

  // Only the month's own transactions are needed unless a budget rolls over, in
  // which case the chain back to its start month matters too.
  const needsHistory = budgets.some((b) => b.rollover);
  const from = needsHistory
    ? monthStart(budgets.reduce((min, b) => (b.effectiveFrom < min ? b.effectiveFrom : min), month))
    : monthStart(month);
  const transactions = await database.transactions
    .where('postedDate')
    .between(from, monthEnd(month), true, true)
    .toArray();

  const progress = allBudgetProgress(
    budgets,
    month,
    transactions,
    { categories, today: todayIso() },
    { warnThreshold: settings?.budgetWarnThreshold ?? 0.8 },
  );

  return {
    progress,
    totalLimitMinor: progress.reduce((s, p) => s + p.effectiveLimitMinor, 0),
    totalSpentMinor: progress.reduce((s, p) => s + p.spentMinor, 0),
  };
}

/**
 * Re-evaluate budget alerts for a month.
 *
 * Alert ids are deterministic, so raising the same alert twice is a no-op and
 * the user is told once per level per month rather than on every write. When a
 * deleted transaction pushes a category back under its limit, the stale alert is
 * dismissed rather than left to nag.
 */
export async function refreshAlerts(
  month: MonthKey = monthKeyToday(),
  database: ExpenseDb = defaultDb,
): Promise<Alert[]> {
  const settings = await database.settings.get('singleton');
  const { progress } = await loadMonthProgress(month, database);
  const fresh = alertsFor(progress, settings?.currency ?? 'USD');
  const timestamp = now();

  const existing = (await database.alerts.where('kind').equals('budget').toArray()).filter(
    (a) => a.month === month,
  );
  const freshIds = new Set(fresh.map((a) => a.id));

  await database.transaction('rw', database.alerts, async () => {
    for (const alert of fresh) {
      const current = await database.alerts.get(alert.id);
      if (current) continue; // already raised; do not re-notify
      await database.alerts.add({ ...alert, createdAt: timestamp });
    }
    // De-escalation: an alert that no longer applies is dismissed.
    for (const stale of existing) {
      if (freshIds.has(stale.id) || stale.dismissedAt) continue;
      await database.alerts.update(stale.id, { dismissedAt: timestamp });
    }
  });

  return fresh;
}

export async function activeAlerts(database: ExpenseDb = defaultDb): Promise<Alert[]> {
  const rows = await database.alerts.toArray();
  return rows.filter((a) => !a.dismissedAt).sort((a, b) => b.createdAt - a.createdAt);
}

export async function dismissAlert(id: string, database: ExpenseDb = defaultDb): Promise<void> {
  await database.alerts.update(id, { dismissedAt: now() });
}

export async function markAlertRead(id: string, database: ExpenseDb = defaultDb): Promise<void> {
  await database.alerts.update(id, { readAt: now() });
}
