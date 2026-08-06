import { db as defaultDb, type ExpenseDb } from '../db';
import type { Holding, IsoDate, Minor, Uuid } from '@/domain/types';
import { newId, now } from '@/lib/id';
import { byValueDesc } from '@/domain/holdings';

export async function list(database: ExpenseDb = defaultDb): Promise<Holding[]> {
  return (await database.holdings.toArray()).sort(byValueDesc);
}

export async function listForAccount(
  accountId: Uuid,
  database: ExpenseDb = defaultDb,
): Promise<Holding[]> {
  const rows = await database.holdings.where('accountId').equals(accountId).toArray();
  return rows.sort(byValueDesc);
}

export interface NewHoldingInput {
  accountId: Uuid;
  name: string;
  symbol?: string;
  quantityMilli: number;
  priceMinor: Minor;
  priceAsOf: IsoDate;
  costBasisMinor?: Minor;
}

export async function create(
  input: NewHoldingInput,
  database: ExpenseDb = defaultDb,
): Promise<Holding> {
  const stamp = now();
  const holding: Holding = {
    id: newId(),
    accountId: input.accountId,
    name: input.name.trim(),
    symbol: input.symbol?.trim().toUpperCase() || undefined,
    quantityMilli: input.quantityMilli,
    priceMinor: input.priceMinor,
    priceAsOf: input.priceAsOf,
    costBasisMinor: input.costBasisMinor,
    archived: false,
    createdAt: stamp,
    updatedAt: stamp,
  };
  await database.holdings.put(holding);
  return holding;
}

export async function update(
  id: Uuid,
  patch: Partial<Omit<Holding, 'id' | 'createdAt'>>,
  database: ExpenseDb = defaultDb,
): Promise<void> {
  await database.holdings.update(id, { ...patch, updatedAt: now() });
}

export async function remove(id: Uuid, database: ExpenseDb = defaultDb): Promise<void> {
  await database.holdings.delete(id);
}

export async function removeForAccount(
  accountId: Uuid,
  database: ExpenseDb = defaultDb,
): Promise<void> {
  await database.holdings.where('accountId').equals(accountId).delete();
}
