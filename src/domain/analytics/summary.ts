/**
 * Spending analytics. Pure functions over Transaction arrays — no DB, no React,
 * no charting library. Every number the dashboard shows is computed and tested
 * here, so a chart can be swapped without re-verifying the maths.
 *
 * One rule governs all of it: transfers never count as spending. A credit-card
 * payment moving $800 from checking to a card is not $800 of new spending — the
 * purchases it covers were already recorded. Counting it would inflate a month
 * by the entire card balance.
 */

import type { Category, CategoryKind, IsoDate, Minor, MonthKey, Transaction, Uuid } from '../types';
import { monthEnd, monthKeyOf, monthStart } from '../dates';

export interface AnalyticsOptions {
  /** Category lookup, used to resolve kind and to roll children into parents. */
  categories: readonly Category[];
}

/** An inclusive date window. Both ends are civil dates, so both are included. */
export interface DateRange {
  from: IsoDate;
  to: IsoDate;
}

export interface Tally {
  spentMinor: Minor;
  count: number;
}

export function monthRange(month: MonthKey): DateRange {
  return { from: monthStart(month), to: monthEnd(month) };
}

/**
 * IsoDate strings sort lexicographically == chronologically (see dates.ts), so
 * a range test is a plain string comparison with no parsing and no timezone.
 */
function inRange(date: IsoDate, range: DateRange): boolean {
  return date >= range.from && date <= range.to;
}

function kindOf(categories: Map<Uuid, Category>, id: Uuid): CategoryKind {
  return categories.get(id)?.kind ?? 'expense';
}

export function categoryMap(categories: readonly Category[]): Map<Uuid, Category> {
  return new Map(categories.map((c) => [c.id, c]));
}

/** Rows that participate in any spend or income figure. */
export function countable(txns: readonly Transaction[], categories: Map<Uuid, Category>): Transaction[] {
  return txns.filter(
    (t) => !t.deletedAt && !t.excluded && kindOf(categories, t.categoryId) !== 'transfer',
  );
}

export interface MonthSummary {
  month: MonthKey;
  /** Positive magnitude of money out. */
  spentMinor: Minor;
  /** Positive magnitude of money in. */
  incomeMinor: Minor;
  /** income - spent. Negative means you spent more than you earned. */
  netMinor: Minor;
  transactionCount: number;
}

/**
 * Net spend per expense category for a month.
 *
 * Shared by summarizeMonth and categoryBreakdown so the headline figure and the
 * bars beneath it are the same number by construction. They used to be computed
 * two different ways — the headline summing outflows by sign, the breakdown
 * netting refunds per category — which let the dashboard show a total with an
 * empty breakdown under it.
 *
 * An inflow in an EXPENSE category is a refund and reduces that category,
 * floored at zero. An inflow in an INCOME category is income. Transfers count as
 * neither.
 */
export interface TallyOptions {
  /**
   * 'group' rolls a child category into its parent (the default, and what
   * budgets and the dashboard breakdown use). 'leaf' keeps each category on its
   * own — needed by the cash-flow diagram's rightmost column.
   */
  level?: 'group' | 'leaf';
}

/**
 * Net spend per expense category over a date range.
 *
 * THE single source of spend. summarizeMonth, categoryBreakdown, monthlyTrend
 * and the cash-flow diagram all route through here, so the headline figure, the
 * bars beneath it, the trend and the Sankey are the same number by
 * construction. They were once computed several different ways, which let the
 * dashboard show a total with an empty breakdown under it.
 */
export function tallyExpenses(
  txns: readonly Transaction[],
  range: DateRange,
  cats: Map<Uuid, Category>,
  opts: TallyOptions = {},
): Map<Uuid, Tally> {
  const rollUp = (id: Uuid): Uuid =>
    opts.level === 'leaf' ? id : (cats.get(id)?.parentId ?? id);
  const acc = new Map<Uuid, Tally>();

  for (const t of countable(txns, cats)) {
    if (!inRange(t.postedDate, range)) continue;
    if (kindOf(cats, t.categoryId) !== 'expense') continue;
    const key = rollUp(t.categoryId);
    const entry = acc.get(key) ?? { spentMinor: 0, count: 0 };
    // An inflow in an EXPENSE category is a refund and reduces that category.
    entry.spentMinor += -t.amountMinor;
    entry.count += 1;
    acc.set(key, entry);
  }

  // Floored per category, so a refund larger than the spend cannot produce a
  // negative bar or a negative band.
  for (const [, v] of acc) v.spentMinor = Math.max(0, v.spentMinor);
  return acc;
}

/**
 * Income per category over a date range.
 *
 * Only INCOME-kind categories count. Amounts are summed signed, so a clawback
 * reduces the source it came from; floored at zero for the same reason as
 * expenses.
 */
export function tallyIncome(
  txns: readonly Transaction[],
  range: DateRange,
  cats: Map<Uuid, Category>,
  opts: TallyOptions = {},
): Map<Uuid, Tally> {
  const rollUp = (id: Uuid): Uuid =>
    opts.level === 'leaf' ? id : (cats.get(id)?.parentId ?? id);
  const acc = new Map<Uuid, Tally>();

  for (const t of countable(txns, cats)) {
    if (!inRange(t.postedDate, range)) continue;
    if (kindOf(cats, t.categoryId) !== 'income') continue;
    const key = rollUp(t.categoryId);
    const entry = acc.get(key) ?? { spentMinor: 0, count: 0 };
    entry.spentMinor += t.amountMinor;
    entry.count += 1;
    acc.set(key, entry);
  }

  for (const [, v] of acc) v.spentMinor = Math.max(0, v.spentMinor);
  return acc;
}

export function sumTally(tally: Map<Uuid, Tally>): Minor {
  let total = 0;
  for (const [, v] of tally) total += v.spentMinor;
  return total;
}

/** Back-compat shim for the month-based callers below. */
function tallyExpenseCategories(
  txns: readonly Transaction[],
  month: MonthKey,
  cats: Map<Uuid, Category>,
): Map<Uuid, Tally> {
  return tallyExpenses(txns, monthRange(month), cats);
}

export function summarizeMonth(
  txns: readonly Transaction[],
  month: MonthKey,
  opts: AnalyticsOptions,
): MonthSummary {
  const cats = categoryMap(opts.categories);
  const rows = countable(txns, cats).filter((t) => monthKeyOf(t.postedDate) === month);

  const range = monthRange(month);
  const spent = sumTally(tallyExpenses(txns, range, cats));
  const income = sumTally(tallyIncome(txns, range, cats));

  return {
    month,
    spentMinor: spent,
    incomeMinor: income,
    netMinor: income - spent,
    transactionCount: rows.length,
  };
}

export interface CategoryBreakdownRow {
  categoryId: Uuid;
  name: string;
  color: string;
  /** Positive magnitude spent, net of refunds in the same category. */
  spentMinor: Minor;
  transactionCount: number;
  /** Share of the month's total spend, 0..1. */
  share: number;
  /** Change against the comparison month, in minor units. Undefined when not compared. */
  deltaMinor?: Minor;
}

/**
 * Spend per category for a month, children rolled into their parent.
 *
 * Refunds (inflows tagged to an expense category) reduce that category's spend
 * rather than showing up as income — a returned $80 jacket should un-spend $80.
 * Floored at zero so a large refund cannot render a negative bar.
 */
export function categoryBreakdown(
  txns: readonly Transaction[],
  month: MonthKey,
  opts: AnalyticsOptions,
  compareMonth?: MonthKey,
): CategoryBreakdownRow[] {
  const cats = categoryMap(opts.categories);
  const current = tallyExpenseCategories(txns, month, cats);
  const previous = compareMonth ? tallyExpenseCategories(txns, compareMonth, cats) : undefined;
  const total = [...current.values()].reduce((s, v) => s + v.spentMinor, 0);

  const rows: CategoryBreakdownRow[] = [...current.entries()].map(([categoryId, v]) => {
    const cat = cats.get(categoryId);
    return {
      categoryId,
      name: cat?.name ?? 'Uncategorized',
      color: cat?.color ?? '#94a3b8',
      spentMinor: v.spentMinor,
      transactionCount: v.count,
      share: total === 0 ? 0 : v.spentMinor / total,
      deltaMinor: previous ? v.spentMinor - (previous.get(categoryId)?.spentMinor ?? 0) : undefined,
    };
  });

  // Include categories that had spend last month but none this month, so a
  // dropped-to-zero category is visible rather than silently missing.
  if (previous) {
    for (const [categoryId, v] of previous) {
      if (current.has(categoryId) || v.spentMinor === 0) continue;
      const cat = cats.get(categoryId);
      rows.push({
        categoryId,
        name: cat?.name ?? 'Uncategorized',
        color: cat?.color ?? '#94a3b8',
        spentMinor: 0,
        transactionCount: 0,
        share: 0,
        deltaMinor: -v.spentMinor,
      });
    }
  }

  return rows.sort((a, b) => b.spentMinor - a.spentMinor);
}

export interface TrendPoint {
  month: MonthKey;
  spentMinor: Minor;
  incomeMinor: Minor;
  netMinor: Minor;
}

/**
 * Spend and income per month.
 *
 * Routes through the same tallies as everything else. It used to bucket purely
 * by sign, which meant a refund in an expense category showed up as income here
 * while reducing that category in the breakdown — so the trend chart and the
 * dashboard could quietly disagree about the same month.
 */
export function monthlyTrend(
  txns: readonly Transaction[],
  months: readonly MonthKey[],
  opts: AnalyticsOptions,
): TrendPoint[] {
  const cats = categoryMap(opts.categories);

  return months.map((month) => {
    const range = monthRange(month);
    const spentMinor = sumTally(tallyExpenses(txns, range, cats));
    const incomeMinor = sumTally(tallyIncome(txns, range, cats));
    return { month, spentMinor, incomeMinor, netMinor: incomeMinor - spentMinor };
  });
}

export interface MerchantRow {
  merchantKey: string;
  merchantName: string;
  totalMinor: Minor;
  count: number;
  averageMinor: Minor;
  firstSeen: string;
  lastSeen: string;
}

export function topMerchants(
  txns: readonly Transaction[],
  opts: AnalyticsOptions & { month?: MonthKey; limit?: number },
): MerchantRow[] {
  const cats = categoryMap(opts.categories);
  const rows = countable(txns, cats).filter(
    (t) =>
      t.amountMinor < 0 &&
      t.merchantKey !== '' &&
      (!opts.month || monthKeyOf(t.postedDate) === opts.month),
  );

  const acc = new Map<string, { name: string; total: number; count: number; first: string; last: string }>();
  for (const t of rows) {
    const entry = acc.get(t.merchantKey);
    if (entry) {
      entry.total += -t.amountMinor;
      entry.count += 1;
      if (t.postedDate < entry.first) entry.first = t.postedDate;
      if (t.postedDate > entry.last) entry.last = t.postedDate;
    } else {
      acc.set(t.merchantKey, {
        name: t.merchantName ?? t.merchantKey,
        total: -t.amountMinor,
        count: 1,
        first: t.postedDate,
        last: t.postedDate,
      });
    }
  }

  return [...acc.entries()]
    .map(([merchantKey, v]) => ({
      merchantKey,
      merchantName: v.name,
      totalMinor: v.total,
      count: v.count,
      averageMinor: Math.round(v.total / v.count),
      firstSeen: v.first,
      lastSeen: v.last,
    }))
    .sort((a, b) => b.totalMinor - a.totalMinor)
    .slice(0, opts.limit ?? 10);
}

export interface MonthComparison {
  current: MonthSummary;
  previous: MonthSummary;
  spentDeltaMinor: Minor;
  /** Fractional change, or null when the previous month had no spend to compare. */
  spentDeltaRatio: number | null;
}

export function compareMonths(
  txns: readonly Transaction[],
  month: MonthKey,
  previousMonth: MonthKey,
  opts: AnalyticsOptions,
): MonthComparison {
  const current = summarizeMonth(txns, month, opts);
  const previous = summarizeMonth(txns, previousMonth, opts);
  const delta = current.spentMinor - previous.spentMinor;
  return {
    current,
    previous,
    spentDeltaMinor: delta,
    // Guard against division by zero: "up ∞%" from a zero baseline is noise.
    spentDeltaRatio: previous.spentMinor === 0 ? null : delta / previous.spentMinor,
  };
}
