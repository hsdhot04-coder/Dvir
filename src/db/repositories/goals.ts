import { db as defaultDb, type ExpenseDb } from '../db';
import type { Goal, GoalKind, IsoDate, Minor, Uuid } from '@/domain/types';
import { newId, now } from '@/lib/id';

export async function list(database: ExpenseDb = defaultDb): Promise<Goal[]> {
  const rows = await database.goals.toArray();
  return rows.sort(
    (a, b) => Number(a.archived) - Number(b.archived) || a.sortOrder - b.sortOrder,
  );
}

export async function listActive(database: ExpenseDb = defaultDb): Promise<Goal[]> {
  return (await list(database)).filter((g) => !g.archived);
}

export async function get(id: Uuid, database: ExpenseDb = defaultDb): Promise<Goal | undefined> {
  return database.goals.get(id);
}

export interface NewGoalInput {
  name: string;
  kind: GoalKind;
  targetMinor: Minor;
  accountIds: Uuid[];
  startingMinor?: Minor;
  targetDate?: IsoDate;
  icon?: string;
  note?: string;
}

export async function create(
  input: NewGoalInput,
  database: ExpenseDb = defaultDb,
): Promise<Goal> {
  const stamp = now();
  // Appended, not prepended: a new goal joining at the top would reshuffle a
  // list the user has already learned the shape of.
  const count = await database.goals.count();
  const goal: Goal = {
    id: newId(),
    name: input.name.trim(),
    kind: input.kind,
    targetMinor: input.targetMinor,
    accountIds: [...input.accountIds],
    startingMinor: input.startingMinor,
    targetDate: input.targetDate,
    icon: input.icon,
    note: input.note,
    sortOrder: count,
    archived: false,
    createdAt: stamp,
    updatedAt: stamp,
  };
  await database.goals.put(goal);
  return goal;
}

export async function update(
  id: Uuid,
  patch: Partial<Omit<Goal, 'id' | 'createdAt'>>,
  database: ExpenseDb = defaultDb,
): Promise<void> {
  await database.goals.update(id, { ...patch, updatedAt: now() });
}

export async function archive(
  id: Uuid,
  archived: boolean,
  database: ExpenseDb = defaultDb,
): Promise<void> {
  await update(id, { archived }, database);
}

export async function remove(id: Uuid, database: ExpenseDb = defaultDb): Promise<void> {
  await database.goals.delete(id);
}

/**
 * Detach an account from every goal that references it.
 *
 * Called when an account is deleted. A goal pointing at a missing account would
 * quietly under-count its own progress, which is worse than showing fewer
 * accounts.
 */
export async function detachAccount(
  accountId: Uuid,
  database: ExpenseDb = defaultDb,
): Promise<void> {
  const affected = (await database.goals.toArray()).filter((g) => g.accountIds.includes(accountId));
  const stamp = now();
  await Promise.all(
    affected.map((g) =>
      database.goals.update(g.id, {
        accountIds: g.accountIds.filter((id) => id !== accountId),
        updatedAt: stamp,
      }),
    ),
  );
}
