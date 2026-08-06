import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '@/db/db';
import * as accountsRepo from '@/db/repositories/accounts';
import * as balancesRepo from '@/db/repositories/balances';
import * as goalsRepo from '@/db/repositories/goals';
import * as holdingsRepo from '@/db/repositories/holdings';
import * as categoriesRepo from '@/db/repositories/categories';
import * as settingsRepo from '@/db/repositories/settings';
import * as txnRepo from '@/db/repositories/transactions';
import type { TransactionFilter } from '@/db/repositories/transactions';

/**
 * All data hooks go through Dexie's useLiveQuery.
 *
 * There is no server, so IndexedDB *is* the store: any write anywhere in the app
 * re-runs the queries that touched the affected tables and every mounted screen
 * updates. That removes the entire cache-invalidation layer a client/server app
 * would need.
 */

export function useCategories() {
  return useLiveQuery(() => categoriesRepo.list(), [], undefined);
}

export function useActiveCategories() {
  return useLiveQuery(() => categoriesRepo.listActive(), [], undefined);
}

export function useAccounts() {
  return useLiveQuery(() => accountsRepo.list(), [], undefined);
}

export function useActiveAccounts() {
  return useLiveQuery(() => accountsRepo.listActive(), [], undefined);
}

export function useSettings() {
  return useLiveQuery(() => settingsRepo.get(), [], undefined);
}

export function useTransactions(filter: TransactionFilter) {
  // The filter object is recreated every render, so the dependency is its
  // serialised form rather than its identity.
  const key = JSON.stringify(filter);
  return useLiveQuery(() => txnRepo.search(filter), [key], undefined);
}

export function useTransaction(id: string | null) {
  return useLiveQuery(() => (id ? txnRepo.get(id) : Promise.resolve(undefined)), [id], undefined);
}

export function useRecentMerchants() {
  return useLiveQuery(() => txnRepo.recentMerchants(), [], undefined);
}

export function useTransactionCount() {
  return useLiveQuery(() => db.transactions.count(), [], undefined);
}

export function useTrashCount() {
  return useLiveQuery(() => db.transactions.where('deletedAt').above(0).count(), [], undefined);
}

// ------------------------------------------------------- balances & wealth ---

export function useBalanceSnapshots() {
  return useLiveQuery(() => balancesRepo.list(), [], undefined);
}

export function useGoals() {
  return useLiveQuery(() => goalsRepo.list(), [], undefined);
}

export function useHoldings() {
  return useLiveQuery(() => holdingsRepo.list(), [], undefined);
}
