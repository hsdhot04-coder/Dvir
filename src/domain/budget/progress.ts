/**
 * Budget progress and alerts. Pure.
 *
 * Two things here are load-bearing rather than cosmetic:
 *
 *  - Transfers are excluded from spend. A credit-card payment is not new
 *    spending; counting it would blow through every budget the moment a card is
 *    paid off.
 *  - Refunds reduce spend rather than counting as income. A returned $80 jacket
 *    should un-spend $80 from Shopping, floored at zero so a big refund cannot
 *    render a negative bar.
 */

import type {
  Alert,
  AlertLevel,
  Budget,
  Category,
  Minor,
  MonthKey,
  Transaction,
  Uuid,
} from '../types';
import { daysInMonthKey, monthEnd, monthKeyOf, monthStart, addMonthKey, formatMonthKey } from '../dates';
import { formatMoney } from '../money';

export interface BudgetContext {
  categories: readonly Category[];
  /** Today, so "pace" is deterministic in tests. */
  today: string;
}

/** A budget's effective limit for a month, or null when it does not apply. */
export function limitForMonth(budget: Budget, month: MonthKey): Minor | null {
  if (month < budget.effectiveFrom) return null;
  if (budget.effectiveTo && month >= budget.effectiveTo) return null;
  return budget.limitMinor;
}

/** The budget rows that apply to a given month, at most one per category. */
export function budgetsForMonth(budgets: readonly Budget[], month: MonthKey): Budget[] {
  const byCategory = new Map<Uuid, Budget>();
  for (const b of budgets) {
    if (limitForMonth(b, month) === null) continue;
    const current = byCategory.get(b.categoryId);
    // Later effectiveFrom wins, so an edited limit supersedes the older row.
    if (!current || b.effectiveFrom > current.effectiveFrom) byCategory.set(b.categoryId, b);
  }
  return [...byCategory.values()];
}

/** A category plus every child that rolls up into it. */
export function categoryFamily(categories: readonly Category[], categoryId: Uuid): Set<Uuid> {
  const ids = new Set<Uuid>([categoryId]);
  for (const c of categories) if (c.parentId === categoryId) ids.add(c.id);
  return ids;
}

/**
 * Spend for one category family in one month.
 *
 * Outflows add, inflows (refunds) subtract, and the result is floored at zero.
 */
export function spendFor(
  transactions: readonly Transaction[],
  categoryId: Uuid,
  month: MonthKey,
  ctx: BudgetContext,
): Minor {
  const family = categoryFamily(ctx.categories, categoryId);
  const kinds = new Map(ctx.categories.map((c) => [c.id, c.kind]));

  let total = 0;
  for (const t of transactions) {
    if (t.deletedAt || t.excluded) continue;
    if (monthKeyOf(t.postedDate) !== month) continue;
    if (!family.has(t.categoryId)) continue;
    if (kinds.get(t.categoryId) === 'transfer') continue;
    total += -t.amountMinor;
  }
  return Math.max(0, total);
}

export interface BudgetProgress {
  budgetId: Uuid;
  categoryId: Uuid;
  categoryName: string;
  color: string;
  month: MonthKey;
  limitMinor: Minor;
  /** Limit including any rollover carried in. */
  effectiveLimitMinor: Minor;
  rolloverInMinor: Minor;
  spentMinor: Minor;
  remainingMinor: Minor;
  /** spent / effective limit. Can exceed 1. */
  ratio: number;
  /**
   * Linear projection of the month's total spend from the pace so far.
   * Far more actionable than a raw percentage on the 8th of the month.
   */
  paceMinor: Minor;
  level: AlertLevel | null;
  daysElapsed: number;
  daysInMonth: number;
}

export interface ProgressOptions {
  warnThreshold?: number;
  /** Ignore the pace warning before this day, so one big shop does not shout. */
  paceMinDay?: number;
  paceMultiplier?: number;
}

const PROGRESS_DEFAULTS: Required<ProgressOptions> = {
  warnThreshold: 0.8,
  paceMinDay: 7,
  paceMultiplier: 1.1,
};

/**
 * Rollover carried into a month.
 *
 * Recursive back to the budget's start, memoised. Negative carryover is clamped
 * at one month's limit so a single catastrophic month cannot zero the budget out
 * forever.
 */
export function rolloverInto(
  budget: Budget,
  month: MonthKey,
  transactions: readonly Transaction[],
  ctx: BudgetContext,
  memo = new Map<string, Minor>(),
): Minor {
  if (!budget.rollover) return 0;
  const key = `${budget.id}:${month}`;
  const cached = memo.get(key);
  if (cached !== undefined) return cached;

  const previous = addMonthKey(month, -1);
  if (limitForMonth(budget, previous) === null) {
    memo.set(key, 0);
    return 0;
  }

  const previousLimit = limitForMonth(budget, previous)!;
  const carriedIn = rolloverInto(budget, previous, transactions, ctx, memo);
  const previousSpend = spendFor(transactions, budget.categoryId, previous, ctx);
  const raw = previousLimit + carriedIn - previousSpend;
  const clamped = Math.max(-budget.limitMinor, raw);

  memo.set(key, clamped);
  return clamped;
}

export function budgetProgress(
  budget: Budget,
  month: MonthKey,
  transactions: readonly Transaction[],
  ctx: BudgetContext,
  options: ProgressOptions = {},
): BudgetProgress | null {
  const limit = limitForMonth(budget, month);
  if (limit === null) return null;

  const opts = { ...PROGRESS_DEFAULTS, ...options };
  const category = ctx.categories.find((c) => c.id === budget.categoryId);
  const rolloverIn = rolloverInto(budget, month, transactions, ctx);
  const effectiveLimit = Math.max(0, limit + rolloverIn);
  const spent = spendFor(transactions, budget.categoryId, month, ctx);

  const totalDays = daysInMonthKey(month);
  const currentMonth = monthKeyOf(ctx.today);
  const daysElapsed =
    month < currentMonth
      ? totalDays
      : month > currentMonth
        ? 0
        : Number(ctx.today.slice(8, 10));

  const pace = daysElapsed === 0 ? 0 : Math.round((spent / daysElapsed) * totalDays);
  const ratio = effectiveLimit === 0 ? (spent > 0 ? Infinity : 0) : spent / effectiveLimit;

  let level: AlertLevel | null = null;
  if (ratio >= 1) level = 'over';
  else if (
    ratio >= opts.warnThreshold ||
    (daysElapsed >= opts.paceMinDay &&
      effectiveLimit > 0 &&
      pace / effectiveLimit >= opts.paceMultiplier)
  ) {
    level = 'warn';
  }

  return {
    budgetId: budget.id,
    categoryId: budget.categoryId,
    categoryName: category?.name ?? 'Unknown',
    color: category?.color ?? '#94a3b8',
    month,
    limitMinor: limit,
    effectiveLimitMinor: effectiveLimit,
    rolloverInMinor: rolloverIn,
    spentMinor: spent,
    remainingMinor: effectiveLimit - spent,
    ratio,
    paceMinor: pace,
    level,
    daysElapsed,
    daysInMonth: totalDays,
  };
}

export function allBudgetProgress(
  budgets: readonly Budget[],
  month: MonthKey,
  transactions: readonly Transaction[],
  ctx: BudgetContext,
  options: ProgressOptions = {},
): BudgetProgress[] {
  return budgetsForMonth(budgets, month)
    .map((b) => budgetProgress(b, month, transactions, ctx, options))
    .filter((p): p is BudgetProgress => p !== null)
    .sort((a, b) => b.ratio - a.ratio);
}

/**
 * Build the alerts a set of progress rows implies.
 *
 * Ids are deterministic (`kind:subject:month:level`) so re-evaluating after
 * every write is idempotent — the user is told once per level per month, not on
 * every keystroke.
 */
export function alertsFor(progress: readonly BudgetProgress[], currency = 'USD'): Alert[] {
  const out: Alert[] = [];
  const timestamp = 0; // caller stamps; kept out so this stays pure

  for (const p of progress) {
    if (!p.level) continue;
    const overspend = p.spentMinor - p.effectiveLimitMinor;

    out.push({
      id: `budget:${p.budgetId}:${p.month}:${p.level}`,
      kind: 'budget',
      level: p.level,
      subjectId: p.budgetId,
      month: p.month,
      title:
        p.level === 'over'
          ? `${p.categoryName} is over budget`
          : `${p.categoryName} is close to its limit`,
      body:
        p.level === 'over'
          ? `You have spent ${formatMoney(p.spentMinor, { currency, signDisplay: 'never' })} of ${formatMoney(
              p.effectiveLimitMinor,
              { currency, signDisplay: 'never' },
            )} — ${formatMoney(overspend, { currency, signDisplay: 'never' })} over.`
          : `${formatMoney(p.spentMinor, { currency, signDisplay: 'never' })} of ${formatMoney(
              p.effectiveLimitMinor,
              { currency, signDisplay: 'never' },
            )} spent. At this pace you will reach ${formatMoney(p.paceMinor, {
              currency,
              signDisplay: 'never',
            })} by the end of ${formatMonthKey(p.month)}.`,
      createdAt: timestamp,
    });
  }

  return out;
}

/** Human phrasing for the pace projection. */
export function paceMessage(p: BudgetProgress, currency = 'USD'): string | null {
  if (p.daysElapsed === 0 || p.daysElapsed >= p.daysInMonth) return null;
  if (p.paceMinor <= p.effectiveLimitMinor) {
    return `On track — about ${formatMoney(p.paceMinor, { currency, signDisplay: 'never' })} by month end.`;
  }
  return `On track to spend ${formatMoney(p.paceMinor, { currency, signDisplay: 'never' })} of your ${formatMoney(
    p.effectiveLimitMinor,
    { currency, signDisplay: 'never' },
  )} budget.`;
}

/** Date bounds for a month, for callers that need to query a range. */
export function monthBounds(month: MonthKey): { from: string; to: string } {
  return { from: monthStart(month), to: monthEnd(month) };
}
