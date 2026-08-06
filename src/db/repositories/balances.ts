import { db as defaultDb, type ExpenseDb } from '../db';
import type { BalanceSnapshot, IsoDate, Minor, Uuid } from '@/domain/types';
import { now } from '@/lib/id';

/**
 * The composite key. One snapshot per account per day, enforced by the id
 * itself rather than by a uniqueness check application code has to remember —
 * the same trick BudgetPeriod uses.
 */
export function snapshotId(accountId: Uuid, asOf: IsoDate): string {
  return `${accountId}:${asOf}`;
}

export async function list(database: ExpenseDb = defaultDb): Promise<BalanceSnapshot[]> {
  return database.balanceSnapshots.toArray();
}

export async function listForAccount(
  accountId: Uuid,
  database: ExpenseDb = defaultDb,
): Promise<BalanceSnapshot[]> {
  const rows = await database.balanceSnapshots.where('accountId').equals(accountId).toArray();
  return rows.sort((a, b) => a.asOf.localeCompare(b.asOf));
}

export interface RecordBalanceInput {
  accountId: Uuid;
  asOf: IsoDate;
  balanceMinor: Minor;
  note?: string;
}

/**
 * Record a balance, replacing any reading already taken that day.
 *
 * Same-day overwrite is the intended behaviour: entering a balance twice on one
 * day is a correction, not a second observation.
 *
 * The account's own `balanceMinor` / `balanceAsOf` are kept in step, but only
 * ever moved FORWARD — back-filling last month's balance must not overwrite the
 * account's latest known figure.
 */
export async function record(
  input: RecordBalanceInput,
  database: ExpenseDb = defaultDb,
): Promise<BalanceSnapshot> {
  const id = snapshotId(input.accountId, input.asOf);
  const stamp = now();

  return database.transaction('rw', database.balanceSnapshots, database.accounts, async () => {
    const existing = await database.balanceSnapshots.get(id);
    const snapshot: BalanceSnapshot = {
      id,
      accountId: input.accountId,
      asOf: input.asOf,
      balanceMinor: input.balanceMinor,
      note: input.note,
      createdAt: existing?.createdAt ?? stamp,
      updatedAt: stamp,
    };
    await database.balanceSnapshots.put(snapshot);

    const account = await database.accounts.get(input.accountId);
    if (account && (account.balanceAsOf === undefined || input.asOf >= account.balanceAsOf)) {
      await database.accounts.update(input.accountId, {
        balanceMinor: input.balanceMinor,
        balanceAsOf: input.asOf,
        updatedAt: stamp,
      });
    }
    return snapshot;
  });
}

export async function remove(id: string, database: ExpenseDb = defaultDb): Promise<void> {
  await database.balanceSnapshots.delete(id);
}

/** Drop an account's whole history. Called when the account itself is deleted. */
export async function removeForAccount(
  accountId: Uuid,
  database: ExpenseDb = defaultDb,
): Promise<void> {
  await database.balanceSnapshots.where('accountId').equals(accountId).delete();
}
