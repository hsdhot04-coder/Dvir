import type { Table } from 'dexie';
import { db as defaultDb, type ExpenseDb } from '../db';
import type { IsoDate, Minor, MonthKey, Transaction, Uuid } from '@/domain/types';
import { UNCATEGORIZED_ID } from '@/domain/types';
import { monthEnd, monthStart, todayIso } from '@/domain/dates';
import { normalizeMerchant, displayMerchantName } from '@/domain/merchant/normalize';
import { makeDedupKey, dedupPrefix } from '@/domain/dedup/key';
import { newId, now } from '@/lib/id';

export interface TransactionFilter {
  from?: IsoDate;
  to?: IsoDate;
  month?: MonthKey;
  accountIds?: Uuid[];
  categoryIds?: Uuid[];
  /** Free text over description, merchant name and notes. */
  search?: string;
  minAmountMinor?: Minor;
  maxAmountMinor?: Minor;
  direction?: 'in' | 'out';
  tags?: string[];
  includeDeleted?: boolean;
  includeExcluded?: boolean;
  limit?: number;
}

export interface NewTransactionInput {
  accountId: Uuid;
  postedDate: IsoDate;
  amountMinor: Minor;
  descriptionRaw: string;
  currency?: string;
  merchantName?: string;
  categoryId?: Uuid;
  categorySource?: Transaction['categorySource'];
  categoryRuleId?: Uuid;
  memo?: string;
  notes?: string;
  tags?: string[];
  excluded?: boolean;
  source?: Transaction['source'];
}

function table(database: ExpenseDb): Table<Transaction, string> {
  return database.transactions;
}

/**
 * Build a complete Transaction from user input.
 *
 * Manual entries get a dedup key too, so that a later file import of the same
 * charge can recognise it rather than double-counting the day.
 */
export function buildTransaction(input: NewTransactionInput, ordinal = 0): Transaction {
  const timestamp = now();
  const merchantKey = normalizeMerchant(input.descriptionRaw);
  return {
    id: newId(),
    accountId: input.accountId,
    postedDate: input.postedDate,
    amountMinor: input.amountMinor,
    currency: input.currency ?? 'USD',
    descriptionRaw: input.descriptionRaw,
    merchantKey,
    merchantName: input.merchantName ?? (merchantKey ? displayMerchantName(merchantKey) : undefined),
    memo: input.memo,
    notes: input.notes,
    categoryId: input.categoryId ?? UNCATEGORIZED_ID,
    categorySource: input.categorySource ?? 'default',
    categoryRuleId: input.categoryRuleId,
    tags: input.tags,
    excluded: input.excluded,
    source: input.source ?? 'manual',
    dedupKey: makeDedupKey(input.postedDate, input.amountMinor, input.descriptionRaw, ordinal),
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}

/**
 * Insert a manual transaction, resolving the ordinal against what is already
 * stored so the unique [accountId+dedupKey] index cannot reject a legitimate
 * second identical charge on the same day.
 */
export async function create(
  input: NewTransactionInput,
  database: ExpenseDb = defaultDb,
): Promise<Transaction> {
  return database.transaction('rw', database.transactions, async () => {
    const prefix = dedupPrefix(input.postedDate, input.amountMinor, input.descriptionRaw);
    const sameDay = await table(database)
      .where('[accountId+postedDate]')
      .equals([input.accountId, input.postedDate])
      .toArray();
    const ordinal = sameDay.filter((t) => t.dedupKey.startsWith(prefix + '|')).length;
    const txn = buildTransaction(input, ordinal);
    await table(database).add(txn);
    return txn;
  });
}

export async function get(id: Uuid, database: ExpenseDb = defaultDb): Promise<Transaction | undefined> {
  return table(database).get(id);
}

export async function update(
  id: Uuid,
  changes: Partial<Transaction>,
  database: ExpenseDb = defaultDb,
): Promise<void> {
  const patch: Partial<Transaction> = { ...changes, updatedAt: now() };
  // Keep the merchant key in lockstep with the description it derives from.
  if (changes.descriptionRaw !== undefined) {
    patch.merchantKey = normalizeMerchant(changes.descriptionRaw);
  }
  await table(database).update(id, patch);
}

/**
 * Change a transaction's category.
 *
 * Always marks the source as 'user', which is permanently sticky: no rule
 * re-run, bulk re-apply or re-import ever overwrites it.
 */
export async function setCategory(
  id: Uuid,
  categoryId: Uuid,
  database: ExpenseDb = defaultDb,
): Promise<void> {
  await table(database).update(id, {
    categoryId,
    categorySource: 'user',
    categoryRuleId: undefined,
    updatedAt: now(),
  });
}

/** Soft delete — recoverable from the trash. */
export async function softDelete(id: Uuid, database: ExpenseDb = defaultDb): Promise<void> {
  await table(database).update(id, { deletedAt: now(), updatedAt: now() });
}

export async function restore(id: Uuid, database: ExpenseDb = defaultDb): Promise<void> {
  await table(database).update(id, { deletedAt: undefined, updatedAt: now() });
}

export async function hardDelete(id: Uuid, database: ExpenseDb = defaultDb): Promise<void> {
  await table(database).delete(id);
}

/** Permanently remove everything currently in the trash. */
export async function emptyTrash(database: ExpenseDb = defaultDb): Promise<number> {
  const deleted = await table(database).where('deletedAt').above(0).primaryKeys();
  await table(database).bulkDelete(deleted);
  return deleted.length;
}

export async function listDeleted(database: ExpenseDb = defaultDb): Promise<Transaction[]> {
  const rows = await table(database).where('deletedAt').above(0).toArray();
  return rows.sort((a, b) => (b.deletedAt ?? 0) - (a.deletedAt ?? 0));
}

/**
 * Query transactions.
 *
 * Picks an index-backed starting collection where the filter allows one, then
 * applies the remaining predicates in memory. At the scale this app targets
 * (tens of thousands of rows) that is comfortably fast, and it keeps the query
 * logic in one readable place rather than spread across a dozen index paths.
 */
export async function search(
  filter: TransactionFilter = {},
  database: ExpenseDb = defaultDb,
): Promise<Transaction[]> {
  const from = filter.month ? monthStart(filter.month) : filter.from;
  const to = filter.month ? monthEnd(filter.month) : filter.to;

  let rows: Transaction[];
  const singleAccount = filter.accountIds?.length === 1 ? filter.accountIds[0] : undefined;

  if (singleAccount && from && to) {
    rows = await table(database)
      .where('[accountId+postedDate]')
      .between([singleAccount, from], [singleAccount, to], true, true)
      .toArray();
  } else if (from && to) {
    rows = await table(database).where('postedDate').between(from, to, true, true).toArray();
  } else if (from) {
    rows = await table(database).where('postedDate').aboveOrEqual(from).toArray();
  } else if (to) {
    rows = await table(database).where('postedDate').belowOrEqual(to).toArray();
  } else if (singleAccount) {
    rows = await table(database).where('accountId').equals(singleAccount).toArray();
  } else {
    rows = await table(database).toArray();
  }

  const needle = filter.search?.trim().toLowerCase();
  const accountSet = filter.accountIds && filter.accountIds.length > 1 ? new Set(filter.accountIds) : null;
  const categorySet = filter.categoryIds?.length ? new Set(filter.categoryIds) : null;
  const tagSet = filter.tags?.length ? new Set(filter.tags) : null;

  const out = rows.filter((t) => {
    if (!filter.includeDeleted && t.deletedAt) return false;
    if (!filter.includeExcluded && t.excluded) return false;
    if (accountSet && !accountSet.has(t.accountId)) return false;
    if (categorySet && !categorySet.has(t.categoryId)) return false;
    if (filter.minAmountMinor !== undefined && t.amountMinor < filter.minAmountMinor) return false;
    if (filter.maxAmountMinor !== undefined && t.amountMinor > filter.maxAmountMinor) return false;
    if (filter.direction === 'in' && t.amountMinor <= 0) return false;
    if (filter.direction === 'out' && t.amountMinor >= 0) return false;
    if (tagSet && !(t.tags ?? []).some((tag) => tagSet.has(tag))) return false;
    if (needle) {
      const haystack = `${t.descriptionRaw} ${t.merchantName ?? ''} ${t.notes ?? ''} ${t.memo ?? ''}`.toLowerCase();
      if (!haystack.includes(needle)) return false;
    }
    return true;
  });

  // Newest first, with a stable tiebreak so list order never flickers.
  out.sort((a, b) => (a.postedDate === b.postedDate ? b.createdAt - a.createdAt : a.postedDate < b.postedDate ? 1 : -1));
  return filter.limit ? out.slice(0, filter.limit) : out;
}

/** All live transactions in a month, for budget and analytics math. */
export async function listForMonth(
  month: MonthKey,
  database: ExpenseDb = defaultDb,
): Promise<Transaction[]> {
  return search({ month }, database);
}

/** Live transactions since a date, used by recurrence detection. */
export async function listSince(from: IsoDate, database: ExpenseDb = defaultDb): Promise<Transaction[]> {
  const rows = await table(database).where('postedDate').aboveOrEqual(from).toArray();
  return rows.filter((t) => !t.deletedAt);
}

/**
 * Live transactions within an inclusive date window.
 *
 * Range-scoped rather than reusing listSince: a twelve-month report should not
 * pull the whole table, and postedDate is indexed for exactly this.
 */
export async function listBetween(
  from: IsoDate,
  to: IsoDate,
  database: ExpenseDb = defaultDb,
): Promise<Transaction[]> {
  const rows = await database.transactions
    .where('postedDate')
    .between(from, to, true, true)
    .toArray();
  return rows.filter((t) => !t.deletedAt);
}

export async function listAllLive(database: ExpenseDb = defaultDb): Promise<Transaction[]> {
  const rows = await table(database).toArray();
  return rows.filter((t) => !t.deletedAt);
}

export async function countAll(database: ExpenseDb = defaultDb): Promise<number> {
  return table(database).count();
}

/** Distinct merchant names seen recently, for the quick-add autocomplete. */
export async function recentMerchants(
  limit = 40,
  database: ExpenseDb = defaultDb,
): Promise<Array<{ merchantKey: string; merchantName: string; categoryId: Uuid; count: number }>> {
  const rows = await table(database).where('postedDate').belowOrEqual(todayIso()).reverse().limit(600).toArray();
  const acc = new Map<string, { merchantName: string; categoryId: Uuid; count: number }>();
  for (const t of rows) {
    if (t.deletedAt || !t.merchantKey) continue;
    const existing = acc.get(t.merchantKey);
    if (existing) existing.count += 1;
    else
      acc.set(t.merchantKey, {
        merchantName: t.merchantName ?? displayMerchantName(t.merchantKey),
        categoryId: t.categoryId,
        count: 1,
      });
  }
  return [...acc.entries()]
    .map(([merchantKey, v]) => ({ merchantKey, ...v }))
    .sort((a, b) => b.count - a.count)
    .slice(0, limit);
}

/** Every transaction belonging to an import batch. */
export async function listByBatch(
  batchId: Uuid,
  database: ExpenseDb = defaultDb,
): Promise<Transaction[]> {
  return table(database).where('importBatchId').equals(batchId).toArray();
}

/** Rows flagged as possible duplicates, awaiting review. */
export async function listPossibleDuplicates(
  batchId: Uuid | undefined,
  database: ExpenseDb = defaultDb,
): Promise<Transaction[]> {
  const rows = batchId
    ? await table(database).where('importBatchId').equals(batchId).toArray()
    : await table(database).toArray();
  return rows.filter((t) => t.duplicateOfId && !t.deletedAt);
}
