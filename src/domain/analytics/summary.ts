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

import type { Category, CategoryKind, Minor, MonthKey, Transaction, Uuid } from '../types';
import { monthKeyOf } from '../dates';

export interface AnalyticsOptions {
  /** Category lookup, used to resolve kind and to roll children into parents. */
  categories: readonly Category[];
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
function tallyExpenseCategories(
  txns: readonly Transaction[],
  month: MonthKey,
  cats: Map<Uuid, Category>,
): Map<Uuid, { spent: number; count: number }> {
  const rollUp = (id: Uuid): Uuid => cats.get(id)?.parentId ?? id;
  const acc = new Map<Uuid, { spent: number; count: number }>();

  for (const t of countable(txns, cats)) {
    if (monthKeyOf(t.postedDate) !== month) continue;
    if (kindOf(cats, t.categoryId) !== 'expense') continue;
    const key = rollUp(t.categoryId);
    const entry = acc.get(key) ?? { spent: 0, count: 0 };
    entry.spent += -t.amountMinor;
    entry.count += 1;
    acc.set(key, entry);
  }

  for (const [, v] of acc) v.spent = Math.max(0, v.spent);
  return acc;
}

export function summarizeMonth(
  txns: readonly Transaction[],
  month: MonthKey,
  opts: AnalyticsOptions,
): MonthSummary {
  const cats = categoryMap(opts.categories);
  const rows = countable(txns, cats).filter((t) => monthKeyOf(t.postedDate) === month);

  const spent = [...tallyExpenseCategories(txns, month, cats).values()].reduce(
    (s, v) => s + v.spent,
    0,
  );

  let income = 0;
  for (const t of rows) {
    if (kindOf(cats, t.categoryId) === 'income') income += t.amountMinor;
  }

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
  const total = [...current.values()].reduce((s, v) => s + v.spent, 0);

  const rows: CategoryBreakdownRow[] = [...current.entries()].map(([categoryId, v]) => {
    const cat = cats.get(categoryId);
    return {
      categoryId,
      name: cat?.name ?? 'Uncategorized',
      color: cat?.color ?? '#94a3b8',
      spentMinor: v.spent,
      transactionCount: v.count,
      share: total === 0 ? 0 : v.spent / total,
      deltaMinor: previous ? v.spent - (previous.get(categoryId)?.spent ?? 0) : undefined,
    };
  });

  // Include categories that had spend last month but none this month, so a
  // dropped-to-zero category is visible rather than silently missing.
  if (previous) {
    for (const [categoryId, v] of previous) {
      if (current.has(categoryId) || v.spent === 0) continue;
      const cat = cats.get(categoryId);
      rows.push({
        categoryId,
        name: cat?.name ?? 'Uncategorized',
        color: cat?.color ?? '#94a3b8',
        spentMinor: 0,
        transactionCount: 0,
        share: 0,
        deltaMinor: -v.spent,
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

export function monthlyTrend(
  txns: readonly Transaction[],
  months: readonly MonthKey[],
  opts: AnalyticsOptions,
): TrendPoint[] {
  const cats = categoryMap(opts.categories);
  const rows = countable(txns, cats);

  const byMonth = new Map<MonthKey, { spent: number; income: number }>();
  for (const m of months) byMonth.set(m, { spent: 0, income: 0 });

  for (const t of rows) {
    const m = monthKeyOf(t.postedDate);
    const entry = byMonth.get(m);
    if (!entry) continue;
    if (t.amountMinor < 0) entry.spent += -t.amountMinor;
    else entry.income += t.amountMinor;
  }

  return months.map((month) => {
    const e = byMonth.get(month)!;
    return {
      month,
      spentMinor: e.spent,
      incomeMinor: e.income,
      netMinor: e.income - e.spent,
    };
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
