import Dexie, { type Table } from 'dexie';
import type {
  Account,
  Alert,
  Budget,
  BudgetPeriod,
  CategorizationRule,
  Category,
  ImportBatch,
  ImportProfile,
  RecurringSeries,
  Settings,
  Transaction,
} from '@/domain/types';

/**
 * The schema version. Mirrored into every JSON export so a backup taken today
 * can be migrated forward by a future build.
 */
export const SCHEMA_VERSION = 1;

export class ExpenseDb extends Dexie {
  accounts!: Table<Account, string>;
  categories!: Table<Category, string>;
  transactions!: Table<Transaction, string>;
  rules!: Table<CategorizationRule, string>;
  budgets!: Table<Budget, string>;
  budgetPeriods!: Table<BudgetPeriod, string>;
  recurring!: Table<RecurringSeries, string>;
  importProfiles!: Table<ImportProfile, string>;
  importBatches!: Table<ImportBatch, string>;
  alerts!: Table<Alert, string>;
  settings!: Table<Settings, string>;

  constructor(name = 'expense-tracker') {
    super(name);

    // ------------------------------------------------------------------
    // Version 1.
    //
    // NEVER edit a shipped version() block — Dexie replays the chain from
    // whatever version the user's browser is on. Schema changes go in a new
    // version(n) block with its own .upgrade().
    //
    // Index notes:
    //   &[accountId+dedupKey]  unique compound. Dedup is enforced at the storage
    //                          layer, not only in application code, so a bug in
    //                          the import pipeline surfaces as a ConstraintError
    //                          rather than as silent duplicate rows.
    //   [accountId+postedDate] account register + dedup window scans.
    //   [categoryId+postedDate] the hot budget/report query.
    //   [merchantKey+postedDate] recurrence reads one merchant's history in
    //                          date order without touching the rest of the table.
    //   deletedAt              sparse by design: IndexedDB does not index
    //                          `undefined`, so this index contains only deleted
    //                          rows and the trash view is a cheap lookup.
    // ------------------------------------------------------------------
    this.version(1).stores({
      accounts: 'id, name, type, archived, externalId',
      categories: 'id, parentId, kind, archived, sortOrder',
      transactions:
        'id, accountId, postedDate, categoryId, merchantKey, amountMinor, ' +
        'recurringSeriesId, importBatchId, deletedAt, *tags, ' +
        '&[accountId+dedupKey], [accountId+externalId], ' +
        '[accountId+postedDate], [categoryId+postedDate], [merchantKey+postedDate]',
      rules: 'id, priority, matchType, value, categoryId, enabled',
      budgets: 'id, categoryId, effectiveFrom, effectiveTo',
      budgetPeriods: 'id, budgetId, month',
      recurring: 'id, merchantKey, status, userState, nextExpectedDate, isSubscription',
      importProfiles: 'id, headerFingerprint, format, lastUsedAt',
      importBatches: 'id, accountId, importedAt, fileHash',
      alerts: 'id, kind, subjectId, month, createdAt, readAt, dismissedAt',
      settings: 'id',
    });
  }
}

export const db = new ExpenseDb();

/** Wipe every store. Used by "replace" restore and by tests. */
export async function clearAllData(target: ExpenseDb = db): Promise<void> {
  await target.transaction(
    'rw',
    target.tables,
    async () => {
      await Promise.all(target.tables.map((t) => t.clear()));
    },
  );
}
