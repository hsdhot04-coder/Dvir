import { db as defaultDb, type ExpenseDb } from '../db';
import type { Account, Uuid } from '@/domain/types';
import { newId, now } from '@/lib/id';

export async function list(database: ExpenseDb = defaultDb): Promise<Account[]> {
  const rows = await database.accounts.toArray();
  return rows.sort((a, b) => Number(a.archived) - Number(b.archived) || a.name.localeCompare(b.name));
}

export async function listActive(database: ExpenseDb = defaultDb): Promise<Account[]> {
  return (await list(database)).filter((a) => !a.archived);
}

export async function get(id: Uuid, database: ExpenseDb = defaultDb): Promise<Account | undefined> {
  return database.accounts.get(id);
}

export interface NewAccountInput {
  name: string;
  type?: Account['type'];
  institution?: string;
  currency?: string;
  mask?: string;
  externalId?: string;
  providerId?: string;
  invertAmounts?: boolean;
}

export async function create(
  input: NewAccountInput,
  database: ExpenseDb = defaultDb,
): Promise<Account> {
  const timestamp = now();
  const account: Account = {
    id: newId(),
    name: input.name.trim(),
    institution: input.institution,
    type: input.type ?? 'checking',
    currency: input.currency ?? 'USD',
    mask: input.mask,
    externalId: input.externalId,
    providerId: input.providerId,
    invertAmounts: input.invertAmounts,
    archived: false,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
  await database.accounts.add(account);
  return account;
}

export async function update(
  id: Uuid,
  changes: Partial<Account>,
  database: ExpenseDb = defaultDb,
): Promise<void> {
  await database.accounts.update(id, { ...changes, updatedAt: now() });
}

/** Accounts holding transactions are archived, not deleted. */
export async function remove(
  id: Uuid,
  database: ExpenseDb = defaultDb,
): Promise<'deleted' | 'archived'> {
  return database.transaction('rw', database.accounts, database.transactions, async () => {
    const inUse = await database.transactions.where('accountId').equals(id).count();
    if (inUse > 0) {
      await database.accounts.update(id, { archived: true, updatedAt: now() });
      return 'archived' as const;
    }
    await database.accounts.delete(id);
    return 'deleted' as const;
  });
}

/** Find an account previously linked to a provider's account id. */
export async function findByExternalId(
  externalId: string,
  database: ExpenseDb = defaultDb,
): Promise<Account | undefined> {
  return database.accounts.where('externalId').equals(externalId).first();
}
