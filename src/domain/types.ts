/**
 * Every entity in the app. This file is the contract the rest of the codebase
 * is written against, so it deliberately carries the reasoning for the
 * non-obvious fields rather than leaving it in a design doc nobody reads.
 */

import type { Minor } from './money';
import type { IsoDate, MonthKey, Millis } from './dates';

export type { Minor } from './money';
export type { IsoDate, MonthKey, Millis } from './dates';

export type Uuid = string;

// ---------------------------------------------------------------- Account ---

export type AccountType =
  | 'checking'
  | 'savings'
  | 'credit'
  | 'cash'
  | 'loan'
  | 'investment'
  | 'property'
  | 'other';

export interface Account {
  id: Uuid;
  name: string;
  institution?: string;
  type: AccountType;
  currency: string;
  /** Last four digits, for display only. Never a full account number. */
  mask?: string;
  /** Stable id from the source system (OFX ACCTID, Plaid account_id). */
  externalId?: string;
  providerId?: string;
  /** Last balance the source reported. Informational — this app does not reconcile. */
  balanceMinor?: Minor;
  balanceAsOf?: IsoDate;
  /**
   * Some credit-card exports report purchases as positive numbers. When set,
   * imported amounts are negated so the app's "negative = outflow" rule holds.
   */
  invertAmounts?: boolean;
  /**
   * Overrides the default for the account's type. Set it when a type's usual
   * sign is wrong for this account — a "loan" you are owed, say.
   *
   * The balance itself is ALWAYS the positive number the statement shows: a card
   * with $1,200 owed stores +120000. Only netWorthContribution() flips a sign.
   */
  isLiability?: boolean;
  /** Default true. Off for an account you track but do not count as wealth. */
  includeInNetWorth?: boolean;
  sortOrder?: number;
  archived: boolean;
  createdAt: Millis;
  updatedAt: Millis;
}

// -------------------------------------------------------- BalanceSnapshot ---

/**
 * What an account was worth on a given day, as you entered it.
 *
 * The id is `${accountId}:${asOf}` — the same composite-key idempotency
 * BudgetPeriod uses. One snapshot per account per day; entering today's balance
 * twice corrects it rather than stacking a second reading.
 */
export interface BalanceSnapshot {
  id: Uuid;
  accountId: Uuid;
  asOf: IsoDate;
  /** Positive as the statement shows it. See Account.isLiability. */
  balanceMinor: Minor;
  note?: string;
  createdAt: Millis;
  updatedAt: Millis;
}

// ------------------------------------------------------------------ Goal ---

export type GoalKind = 'savings' | 'debt-payoff';

/**
 * Progress is never stored — see domain/goals.ts. There is no GoalPeriod store
 * because, unlike a budget, a goal has no monthly close to materialise.
 */
export interface Goal {
  id: Uuid;
  name: string;
  kind: GoalKind;
  /** For savings, the amount to reach. For debt payoff, the balance to clear. */
  targetMinor: Minor;
  /** Accounts whose balances count toward this goal. */
  accountIds: Uuid[];
  /** Starting point for debt payoff, so progress is measured from somewhere. */
  startingMinor?: Minor;
  targetDate?: IsoDate;
  icon?: string;
  note?: string;
  sortOrder: number;
  archived: boolean;
  createdAt: Millis;
  updatedAt: Millis;
}

// --------------------------------------------------------------- Holding ---

/**
 * One position in an investment account.
 *
 * Quantity is integer THOUSANDTHS of a share. Fractional shares are ordinary
 * now, and a float here would drift against the integer-minor-units discipline
 * every other number in this app follows.
 *
 * There are no live prices — this app has no network. `priceAsOf` is shown
 * everywhere the value is, and the value is never called "market value".
 */
export interface Holding {
  id: Uuid;
  accountId: Uuid;
  symbol?: string;
  name: string;
  quantityMilli: number;
  priceMinor: Minor;
  priceAsOf: IsoDate;
  costBasisMinor?: Minor;
  archived: boolean;
  createdAt: Millis;
  updatedAt: Millis;
}

// --------------------------------------------------------------- Category ---

export type CategoryKind = 'expense' | 'income' | 'transfer';

export interface Category {
  id: Uuid;
  name: string;
  /** One level of nesting only. Children roll up to the parent for budgets and charts. */
  parentId?: Uuid;
  kind: CategoryKind;
  /** Hex colour, used by charts and the category chips. */
  color: string;
  /** lucide-react icon name. */
  icon?: string;
  sortOrder: number;
  /** Seeded categories cannot be deleted, only renamed or archived. */
  isSystem: boolean;
  archived: boolean;
  createdAt: Millis;
  updatedAt: Millis;
}

/**
 * Stable ids for the two reserved categories. They are referenced by rules and
 * by exports, so they must be identical on every device.
 */
export const UNCATEGORIZED_ID = '00000000-0000-4000-8000-000000000001';
export const TRANSFER_ID = '00000000-0000-4000-8000-000000000002';

// ------------------------------------------------------------ Transaction ---

export type TxnSource = 'manual' | 'import';

/**
 * How a transaction's category was assigned. `'user'` is sticky: no rule re-run,
 * bulk re-apply, or re-import ever overwrites a category the user chose.
 */
export type CategorySource = 'user' | 'rule' | 'merchant-history' | 'default';

export interface Transaction {
  id: Uuid;
  accountId: Uuid;
  /** Bank posting date. The date used for ALL reporting and budget math. */
  postedDate: IsoDate;
  /** Authorisation date when the source distinguishes it. Display only. */
  transactionDate?: IsoDate;
  /** Signed minor units. Negative = money out. */
  amountMinor: Minor;
  currency: string;
  /** The description exactly as it appeared in the source. Never mutated. */
  descriptionRaw: string;
  /** Normalised merchant key — drives rules, history and recurrence. Indexed. */
  merchantKey: string;
  /** Friendly display name; user-editable, defaults from the merchant key. */
  merchantName?: string;
  memo?: string;
  notes?: string;
  categoryId: Uuid;
  categorySource: CategorySource;
  categoryRuleId?: Uuid;
  tags?: string[];
  /** Excluded from budgets and trends — reimbursed items, or a kept duplicate. */
  excluded?: boolean;
  pending?: boolean;
  source: TxnSource;

  // --- import provenance and dedup ---
  importBatchId?: Uuid;
  providerId?: string;
  /** OFX FITID / Plaid transaction_id, unique per account. The strong dedup key. */
  externalId?: string;
  /** Deterministic content key, always present. Unique per account. */
  dedupKey: string;
  /** Set when this row looked like a duplicate of another and needs review. */
  duplicateOfId?: Uuid;

  recurringSeriesId?: Uuid;
  createdAt: Millis;
  updatedAt: Millis;
  /**
   * Soft delete. Indexed sparsely — IndexedDB does not index `undefined`, so the
   * index contains only deleted rows, making the trash view a cheap lookup.
   */
  deletedAt?: Millis;
}

// ----------------------------------------------------- CategorizationRule ---

export type RuleMatchType = 'merchant-exact' | 'contains' | 'starts-with' | 'regex';

/** Priority bands. Lower runs first, so a learned rule beats a seeded one. */
export const RULE_PRIORITY = {
  learned: 100,
  user: 200,
  seed: 500,
} as const;

export interface CategorizationRule {
  id: Uuid;
  priority: number;
  matchType: RuleMatchType;
  /** Pre-normalised at save time so matching is a plain string comparison. */
  value: string;
  // Optional extra constraints — ALL must hold for the rule to fire.
  accountId?: Uuid;
  amountMinMinor?: Minor;
  amountMaxMinor?: Minor;
  direction?: 'in' | 'out';
  categoryId: Uuid;
  /** Optionally rewrite the display merchant name on match. */
  setMerchantName?: string;
  enabled: boolean;
  source: 'seed' | 'user' | 'learned';
  matchCount: number;
  lastMatchedAt?: Millis;
  createdAt: Millis;
  updatedAt: Millis;
}

// ----------------------------------------------------------------- Budget ---

export interface Budget {
  id: Uuid;
  categoryId: Uuid;
  /** Always a positive limit on outflow. */
  limitMinor: Minor;
  effectiveFrom: MonthKey;
  /**
   * Exclusive end; undefined means ongoing. Editing a limit closes the old row
   * and opens a new one so historical months keep the limit they actually had.
   */
  effectiveTo?: MonthKey;
  rollover: boolean;
  /** 0..1. Fires the "near limit" alert. */
  warnThreshold: number;
  createdAt: Millis;
  updatedAt: Millis;
}

/** Materialised snapshot for a closed month, so history does not re-scan years of rows. */
export interface BudgetPeriod {
  id: string; // `${budgetId}:${month}`
  budgetId: Uuid;
  month: MonthKey;
  limitMinor: Minor;
  spentMinor: Minor;
  rolloverInMinor: Minor;
  computedAt: Millis;
}

// ------------------------------------------------------------------ Alert ---

export type AlertKind = 'budget' | 'recurring-renewal' | 'recurring-price-change' | 'import-review';
export type AlertLevel = 'info' | 'warn' | 'over';

export interface Alert {
  /** Deterministic `${kind}:${subjectId}:${month}:${level}` — makes re-raising idempotent. */
  id: string;
  kind: AlertKind;
  level: AlertLevel;
  subjectId: Uuid;
  month?: MonthKey;
  title: string;
  body: string;
  createdAt: Millis;
  readAt?: Millis;
  dismissedAt?: Millis;
}

// -------------------------------------------------------- RecurringSeries ---

export type Cadence =
  | 'weekly'
  | 'biweekly'
  | 'semimonthly'
  | 'monthly'
  | 'bimonthly'
  | 'quarterly'
  | 'semiannual'
  | 'annual';

export type SeriesStatus = 'active' | 'lapsed' | 'ended';
export type SeriesUserState = 'unreviewed' | 'confirmed' | 'rejected' | 'ignored';

export interface PriceChange {
  at: IsoDate;
  fromMinor: Minor;
  toMinor: Minor;
}

export interface RecurringSeries {
  id: Uuid;
  merchantKey: string;
  displayName: string;
  accountId?: Uuid;
  categoryId?: Uuid;
  cadence: Cadence;
  /** Median interval in days across matched occurrences. */
  intervalDays: number;
  anchorDayOfMonth?: number;
  anchorDayOfWeek?: number;
  typicalAmountMinor: Minor;
  amountMinMinor: Minor;
  amountMaxMinor: Minor;
  /** True when amounts vary by more than ~15% — utilities, phone bills. */
  variableAmount: boolean;
  firstSeen: IsoDate;
  lastSeen: IsoDate;
  occurrenceCount: number;
  /** Periods where an expected charge did not appear but the series continued. */
  missedPeriods: number;
  nextExpectedDate?: IsoDate;
  /** 0..1. Never presented as certainty — the UI always offers confirm/reject. */
  confidence: number;
  status: SeriesStatus;
  /** User overrides survive every re-scan. A rejected series stays rejected. */
  userState: SeriesUserState;
  isSubscription: boolean;
  priceChanges?: PriceChange[];
  memberTxnIds: Uuid[];
  detectedAt: Millis;
  updatedAt: Millis;
}

// ---------------------------------------------------------- ImportProfile ---

export type SourceFormat = 'csv' | 'ofx';

/** How to derive a signed amount from the source columns. */
export type AmountMode =
  /** One signed column. */
  | { kind: 'single'; amountColumn: string; negateAll: boolean }
  /** Separate debit and credit columns; either may be blank on a given row. */
  | { kind: 'debit-credit'; debitColumn: string; creditColumn: string }
  /** One unsigned column plus a type column ('Debit'/'Credit', 'DR'/'CR'). */
  | {
      kind: 'signed-by-type';
      amountColumn: string;
      typeColumn: string;
      debitValues: string[];
      creditValues: string[];
    };

export interface ImportColumnMap {
  postedDate: string;
  transactionDate?: string;
  description: string;
  /** Extra columns appended to the description for matching. */
  descriptionExtra?: string[];
  memo?: string;
  balance?: string;
  checkNumber?: string;
  /** Some exports carry the bank's own category. Advisory only. */
  category?: string;
}

export interface ImportProfile {
  id: Uuid;
  name: string;
  format: SourceFormat;
  /**
   * Fingerprint of the header row: normalised cells, lowercased, sorted, joined.
   * Auto-selects this profile when a file with the same shape is imported again.
   */
  headerFingerprint: string;
  delimiter?: string;
  /** Rows to skip before the header — some exports prefix account metadata. */
  skipLines?: number;
  hasHeader: boolean;
  columns: ImportColumnMap;
  amount: AmountMode;
  /** Which date layout the source uses, e.g. 'MM/dd/yyyy'. */
  dateFormat: string;
  defaultAccountId?: Uuid;
  createdAt: Millis;
  lastUsedAt?: Millis;
  useCount: number;
}

// ----------------------------------------------------------- ImportBatch ---

export interface ImportRowError {
  row: number;
  message: string;
}

export interface ImportBatch {
  id: Uuid;
  providerId: string;
  profileId?: Uuid;
  accountId: Uuid;
  fileName?: string;
  /** Hash of the raw file bytes — warns when the same file is imported twice. */
  fileHash?: string;
  rowsParsed: number;
  inserted: number;
  updated: number;
  skippedDuplicate: number;
  flaggedPossibleDuplicate: number;
  errors: ImportRowError[];
  dateRange?: { from: IsoDate; to: IsoDate };
  importedAt: Millis;
  revertedAt?: Millis;
}

// --------------------------------------------------------------- Settings ---

export interface RecurringSettings {
  minOccurrences: number;
  amountTolerancePct: number;
  dateToleranceDays: number;
  lookbackMonths: number;
}

export interface Settings {
  id: 'singleton';
  schemaVersion: number;
  currency: string;
  locale: string;
  weekStartsOn: 0 | 1;
  theme: 'system' | 'light' | 'dark';
  defaultAccountId?: Uuid;
  budgetWarnThreshold: number;
  recurring: RecurringSettings;
  /** Drives the backup nag. Browser storage is evictable; this is not optional hygiene. */
  lastExportAt?: Millis;
  exportReminderDays: number;
  storagePersistedGranted?: boolean;
  /** Set once the Reports income-split offer has been accepted or dismissed. */
  incomeSplitPromptDismissedAt?: Millis;
  onboardingComplete: boolean;
  updatedAt: Millis;
}

export const DEFAULT_RECURRING_SETTINGS: RecurringSettings = {
  minOccurrences: 3,
  amountTolerancePct: 0.15,
  dateToleranceDays: 3,
  lookbackMonths: 18,
};
