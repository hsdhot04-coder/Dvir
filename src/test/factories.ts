import type { Account, BalanceSnapshot, Category, Goal, Holding, Transaction, Uuid } from '@/domain/types';
import { TRANSFER_ID, UNCATEGORIZED_ID } from '@/domain/types';
import { normalizeMerchant } from '@/domain/merchant/normalize';
import { makeDedupKey } from '@/domain/dedup/key';

let seq = 0;

export function resetFactories(): void {
  seq = 0;
}

export function makeTransaction(overrides: Partial<Transaction> = {}): Transaction {
  seq += 1;
  const postedDate = overrides.postedDate ?? '2026-03-15';
  const amountMinor = overrides.amountMinor ?? -1000;
  const descriptionRaw = overrides.descriptionRaw ?? `MERCHANT ${seq}`;
  return {
    id: overrides.id ?? `txn-${seq}`,
    accountId: overrides.accountId ?? 'acct-1',
    postedDate,
    amountMinor,
    currency: 'USD',
    descriptionRaw,
    merchantKey: overrides.merchantKey ?? normalizeMerchant(descriptionRaw),
    merchantName: overrides.merchantName,
    categoryId: overrides.categoryId ?? UNCATEGORIZED_ID,
    categorySource: overrides.categorySource ?? 'default',
    source: overrides.source ?? 'manual',
    dedupKey: overrides.dedupKey ?? makeDedupKey(postedDate, amountMinor, descriptionRaw, 0),
    createdAt: overrides.createdAt ?? seq,
    updatedAt: overrides.updatedAt ?? seq,
    ...overrides,
  };
}

export function makeCategory(overrides: Partial<Category> = {}): Category {
  seq += 1;
  return {
    id: overrides.id ?? `cat-${seq}`,
    name: overrides.name ?? `Category ${seq}`,
    kind: overrides.kind ?? 'expense',
    color: overrides.color ?? '#22c55e',
    sortOrder: overrides.sortOrder ?? seq,
    isSystem: false,
    archived: false,
    createdAt: 0,
    updatedAt: 0,
    ...overrides,
  };
}

/** A minimal category set covering the three kinds plus the reserved ids. */
export function standardCategories(): Category[] {
  return [
    makeCategory({ id: UNCATEGORIZED_ID, name: 'Uncategorized', kind: 'expense', color: '#94a3b8' }),
    makeCategory({ id: TRANSFER_ID, name: 'Transfer', kind: 'transfer', color: '#64748b' }),
    makeCategory({ id: 'cat-groceries', name: 'Groceries', kind: 'expense', color: '#22c55e' }),
    makeCategory({ id: 'cat-dining', name: 'Dining', kind: 'expense', color: '#f97316' }),
    makeCategory({ id: 'cat-coffee', name: 'Coffee', kind: 'expense', color: '#f97316', parentId: 'cat-dining' }),
    makeCategory({ id: 'cat-income', name: 'Income', kind: 'income', color: '#16a34a' }),
  ];
}

/**
 * Not typed as Record<string, Uuid>: under noUncheckedIndexedAccess an index
 * signature makes every lookup `string | undefined`, which then fails to satisfy
 * the required `categoryId` on Transaction throughout the tests.
 */
export const CAT = {
  uncategorized: UNCATEGORIZED_ID,
  transfer: TRANSFER_ID,
  groceries: 'cat-groceries',
  dining: 'cat-dining',
  coffee: 'cat-coffee',
  income: 'cat-income',
} as const satisfies Record<string, Uuid>;

export function makeAccount(overrides: Partial<Account> = {}): Account {
  seq += 1;
  return {
    id: overrides.id ?? `acct-${seq}`,
    name: overrides.name ?? `Account ${seq}`,
    type: overrides.type ?? 'checking',
    currency: overrides.currency ?? 'USD',
    archived: overrides.archived ?? false,
    createdAt: overrides.createdAt ?? seq,
    updatedAt: overrides.updatedAt ?? seq,
    ...overrides,
  };
}

/**
 * The id is composite by design — `${accountId}:${asOf}` — so building one by
 * hand with a random id would sidestep the one-per-account-per-day rule the
 * repository relies on.
 */
export function makeBalanceSnapshot(overrides: Partial<BalanceSnapshot> = {}): BalanceSnapshot {
  seq += 1;
  const accountId = overrides.accountId ?? 'acct-1';
  const asOf = overrides.asOf ?? '2026-03-31';
  return {
    id: overrides.id ?? `${accountId}:${asOf}`,
    accountId,
    asOf,
    balanceMinor: overrides.balanceMinor ?? 100000,
    createdAt: overrides.createdAt ?? seq,
    updatedAt: overrides.updatedAt ?? seq,
    ...overrides,
  };
}

export function makeGoal(overrides: Partial<Goal> = {}): Goal {
  seq += 1;
  return {
    id: overrides.id ?? `goal-${seq}`,
    name: overrides.name ?? `Goal ${seq}`,
    kind: overrides.kind ?? 'savings',
    targetMinor: overrides.targetMinor ?? 1000000,
    accountIds: overrides.accountIds ?? ['acct-1'],
    sortOrder: overrides.sortOrder ?? seq,
    archived: overrides.archived ?? false,
    createdAt: overrides.createdAt ?? seq,
    updatedAt: overrides.updatedAt ?? seq,
    ...overrides,
  };
}

export function makeHolding(overrides: Partial<Holding> = {}): Holding {
  seq += 1;
  return {
    id: overrides.id ?? `hold-${seq}`,
    accountId: overrides.accountId ?? 'acct-1',
    name: overrides.name ?? `Holding ${seq}`,
    quantityMilli: overrides.quantityMilli ?? 1000,
    priceMinor: overrides.priceMinor ?? 10000,
    priceAsOf: overrides.priceAsOf ?? '2026-03-31',
    archived: overrides.archived ?? false,
    createdAt: overrides.createdAt ?? seq,
    updatedAt: overrides.updatedAt ?? seq,
    ...overrides,
  };
}
