import { db as defaultDb, type ExpenseDb } from '../db';
import type { Budget, Minor, MonthKey, Uuid } from '@/domain/types';
import { newId, now } from '@/lib/id';

export async function list(database: ExpenseDb = defaultDb): Promise<Budget[]> {
  return database.budgets.toArray();
}

export async function get(id: Uuid, database: ExpenseDb = defaultDb) {
  return database.budgets.get(id);
}

export interface NewBudgetInput {
  categoryId: Uuid;
  limitMinor: Minor;
  effectiveFrom: MonthKey;
  rollover?: boolean;
  warnThreshold?: number;
}

export async function create(
  input: NewBudgetInput,
  database: ExpenseDb = defaultDb,
): Promise<Budget> {
  const timestamp = now();
  const budget: Budget = {
    id: newId(),
    categoryId: input.categoryId,
    limitMinor: Math.abs(input.limitMinor),
    effectiveFrom: input.effectiveFrom,
    rollover: input.rollover ?? false,
    warnThreshold: input.warnThreshold ?? 0.8,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
  await database.budgets.add(budget);
  return budget;
}

/**
 * Change a budget's limit from a given month onward.
 *
 * Closes the current row and opens a new one rather than mutating in place, so
 * a past month keeps reporting the limit it actually had. Editing a budget that
 * has not taken effect yet just updates it — there is no history to protect.
 */
export async function setLimitFrom(
  budgetId: Uuid,
  limitMinor: Minor,
  fromMonth: MonthKey,
  database: ExpenseDb = defaultDb,
): Promise<Budget> {
  return database.transaction('rw', database.budgets, async () => {
    const current = await database.budgets.get(budgetId);
    if (!current) throw new Error('That budget no longer exists.');

    if (current.effectiveFrom >= fromMonth) {
      const updated = { ...current, limitMinor: Math.abs(limitMinor), updatedAt: now() };
      await database.budgets.put(updated);
      return updated;
    }

    await database.budgets.update(budgetId, { effectiveTo: fromMonth, updatedAt: now() });
    return create(
      {
        categoryId: current.categoryId,
        limitMinor,
        effectiveFrom: fromMonth,
        rollover: current.rollover,
        warnThreshold: current.warnThreshold,
      },
      database,
    );
  });
}

export async function update(
  id: Uuid,
  changes: Partial<Budget>,
  database: ExpenseDb = defaultDb,
): Promise<void> {
  await database.budgets.update(id, { ...changes, updatedAt: now() });
}

/** Remove a budget and every alert it raised. */
export async function remove(id: Uuid, database: ExpenseDb = defaultDb): Promise<void> {
  await database.transaction('rw', database.budgets, database.alerts, async () => {
    await database.budgets.delete(id);
    const alertIds = (await database.alerts.where('subjectId').equals(id).primaryKeys()) as string[];
    await database.alerts.bulkDelete(alertIds);
  });
}

/** Every budget row for a category, oldest first — the limit's history. */
export async function historyFor(
  categoryId: Uuid,
  database: ExpenseDb = defaultDb,
): Promise<Budget[]> {
  const rows = await database.budgets.where('categoryId').equals(categoryId).toArray();
  return rows.sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom));
}
