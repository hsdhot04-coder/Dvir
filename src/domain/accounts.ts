/**
 * Accounts, balances and net worth. Pure.
 *
 * The single most dangerous field in this schema is `balanceMinor`, and this
 * module exists to contain it.
 *
 * **A balance is always stored as the positive number the statement shows.** A
 * credit card with $1,200 owed stores `+120000`. A mortgage with $240,000
 * outstanding stores `+24000000`. The alternative — storing debts negative —
 * looks tidier until someone enters a card balance the way it appears on their
 * statement, and net worth silently RISES as their debt grows. That failure has
 * no visible symptom until the number is badly wrong.
 *
 * So the sign flips in exactly one place: `netWorthContribution()`. Nothing else
 * in the app may negate a balance.
 */

import type { Account, AccountType, BalanceSnapshot, IsoDate, Minor, Uuid } from './types';
import { diffDays, todayIso } from './dates';

/**
 * Types that represent money owed rather than money held.
 *
 * A per-account `isLiability` overrides this, for the cases the type cannot
 * express — a loan you are owed, or an "other" account that is a debt.
 */
const LIABILITY_TYPES: ReadonlySet<AccountType> = new Set<AccountType>(['credit', 'loan']);

export function isLiability(account: Pick<Account, 'type' | 'isLiability'>): boolean {
  return account.isLiability ?? LIABILITY_TYPES.has(account.type);
}

/** True unless explicitly excluded. Archived accounts never count. */
export function countsTowardNetWorth(account: Account): boolean {
  return !account.archived && (account.includeInNetWorth ?? true);
}

/**
 * The signed amount an account adds to net worth. **The only sign flip.**
 *
 * @param balanceMinor the positive balance as stored
 */
export function netWorthContribution(
  account: Pick<Account, 'type' | 'isLiability'>,
  balanceMinor: Minor,
): Minor {
  return isLiability(account) ? -balanceMinor : balanceMinor;
}

// ------------------------------------------------------------------ series ---

export interface NetWorthPoint {
  asOf: IsoDate;
  /** null when no account had reported anything yet on this date. */
  netMinor: Minor | null;
  assetsMinor: Minor;
  liabilitiesMinor: Minor;
  /** Accounts that had no snapshot at or before this date. */
  missingAccountIds: Uuid[];
  /** Oldest snapshot date any contributing account is carrying forward from. */
  oldestContributingAsOf: IsoDate | null;
}

/**
 * Latest snapshot per account at or before `asOf`.
 *
 * Last-observation-carried-forward: a balance you entered in March is still the
 * best available answer in April. That is a real assumption, not a fact, which
 * is why every point reports what it is carrying forward from — see
 * `stalenessDays` and the chart's dashed segments.
 */
export function balancesAsOf(
  snapshots: readonly BalanceSnapshot[],
  asOf: IsoDate,
): Map<Uuid, BalanceSnapshot> {
  const latest = new Map<Uuid, BalanceSnapshot>();
  for (const s of snapshots) {
    if (s.asOf > asOf) continue;
    const current = latest.get(s.accountId);
    // Ties on date are impossible by construction — the id is accountId:asOf —
    // but ordering on id keeps this total if a hand-edited backup breaks that.
    if (!current || s.asOf > current.asOf || (s.asOf === current.asOf && s.id > current.id)) {
      latest.set(s.accountId, s);
    }
  }
  return latest;
}

export function netWorthAt(
  accounts: readonly Account[],
  snapshots: readonly BalanceSnapshot[],
  asOf: IsoDate,
): NetWorthPoint {
  const counted = accounts.filter(countsTowardNetWorth);
  const latest = balancesAsOf(snapshots, asOf);

  let assetsMinor = 0;
  let liabilitiesMinor = 0;
  let seen = 0;
  let oldest: IsoDate | null = null;
  const missingAccountIds: Uuid[] = [];

  for (const account of counted) {
    const snap = latest.get(account.id);
    if (!snap) {
      missingAccountIds.push(account.id);
      continue;
    }
    seen += 1;
    if (oldest === null || snap.asOf < oldest) oldest = snap.asOf;
    if (isLiability(account)) liabilitiesMinor += snap.balanceMinor;
    else assetsMinor += snap.balanceMinor;
  }

  return {
    asOf,
    /*
     * Nothing reported yet is `null`, never 0.
     *
     * A zero would draw a line to the origin and read as "you were broke",
     * which is a different claim from "this app did not know yet".
     */
    netMinor: seen === 0 ? null : assetsMinor - liabilitiesMinor,
    assetsMinor,
    liabilitiesMinor,
    missingAccountIds,
    oldestContributingAsOf: oldest,
  };
}

export function netWorthSeries(
  accounts: readonly Account[],
  snapshots: readonly BalanceSnapshot[],
  dates: readonly IsoDate[],
): NetWorthPoint[] {
  return dates.map((d) => netWorthAt(accounts, snapshots, d));
}

// --------------------------------------------------------------- staleness ---

/** Days since this account's most recent snapshot, or null if it has none. */
export function stalenessDays(
  accountId: Uuid,
  snapshots: readonly BalanceSnapshot[],
  today: IsoDate = todayIso(),
): number | null {
  let newest: IsoDate | null = null;
  for (const s of snapshots) {
    if (s.accountId !== accountId) continue;
    if (newest === null || s.asOf > newest) newest = s.asOf;
  }
  return newest === null ? null : Math.max(0, diffDays(newest, today));
}

/**
 * Past this many days a carried-forward balance stops being a fair estimate and
 * the chart says so. Chosen to be longer than a monthly statement cycle, so
 * simply not having updated since last month is not flagged as stale.
 */
export const STALE_AFTER_DAYS = 45;

export function isStale(days: number | null): boolean {
  return days === null || days > STALE_AFTER_DAYS;
}

// ------------------------------------------------------------- currencies ---

/**
 * Net worth sums only accounts in the app's currency, and names the rest.
 *
 * There are no exchange rates in a local-only app with no network. Silently
 * adding €500 to a dollar total produces a wrong number that looks right, which
 * is worse than a smaller total with a visible note attached.
 */
export function splitByCurrency(
  accounts: readonly Account[],
  appCurrency: string,
): { included: Account[]; excluded: Account[] } {
  const included: Account[] = [];
  const excluded: Account[] = [];
  for (const a of accounts) {
    if (a.currency === appCurrency) included.push(a);
    else excluded.push(a);
  }
  return { included, excluded };
}

/** Stable display order: active first, then declared order, then name. */
export function byDisplayOrder(a: Account, b: Account): number {
  return (
    Number(a.archived) - Number(b.archived) ||
    (a.sortOrder ?? Number.MAX_SAFE_INTEGER) - (b.sortOrder ?? Number.MAX_SAFE_INTEGER) ||
    a.name.localeCompare(b.name) ||
    a.id.localeCompare(b.id)
  );
}

export const ACCOUNT_TYPE_LABELS: Record<AccountType, string> = {
  checking: 'Checking',
  savings: 'Savings',
  credit: 'Credit card',
  cash: 'Cash',
  loan: 'Loan',
  investment: 'Investment',
  property: 'Property',
  other: 'Other',
};
