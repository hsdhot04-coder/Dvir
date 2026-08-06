import { describe, it, expect, beforeEach } from 'vitest';
import {
  summarizeMonth,
  categoryBreakdown,
  monthlyTrend,
  topMerchants,
  compareMonths,
  countable,
  categoryMap,
} from './summary';
import { CAT, makeTransaction, resetFactories, standardCategories } from '@/test/factories';

const categories = standardCategories();
const opts = { categories };

beforeEach(resetFactories);

describe('countable', () => {
  it('excludes deleted, excluded and transfer rows', () => {
    const rows = [
      makeTransaction({ amountMinor: -1000, categoryId: CAT.groceries }),
      makeTransaction({ amountMinor: -1000, categoryId: CAT.groceries, deletedAt: 1 }),
      makeTransaction({ amountMinor: -1000, categoryId: CAT.groceries, excluded: true }),
      makeTransaction({ amountMinor: -1000, categoryId: CAT.transfer }),
    ];
    expect(countable(rows, categoryMap(categories))).toHaveLength(1);
  });
});

describe('summarizeMonth', () => {
  it('splits spend and income by sign', () => {
    const rows = [
      makeTransaction({ postedDate: '2026-03-02', amountMinor: -2500, categoryId: CAT.groceries }),
      makeTransaction({ postedDate: '2026-03-10', amountMinor: -1500, categoryId: CAT.dining }),
      makeTransaction({ postedDate: '2026-03-15', amountMinor: 300000, categoryId: CAT.income }),
    ];
    const s = summarizeMonth(rows, '2026-03', opts);
    expect(s.spentMinor).toBe(4000);
    expect(s.incomeMinor).toBe(300000);
    expect(s.netMinor).toBe(296000);
    expect(s.transactionCount).toBe(3);
  });

  it('ignores other months', () => {
    const rows = [
      makeTransaction({ postedDate: '2026-02-28', amountMinor: -9999, categoryId: CAT.groceries }),
      makeTransaction({ postedDate: '2026-03-01', amountMinor: -1000, categoryId: CAT.groceries }),
      makeTransaction({ postedDate: '2026-04-01', amountMinor: -9999, categoryId: CAT.groceries }),
    ];
    expect(summarizeMonth(rows, '2026-03', opts).spentMinor).toBe(1000);
  });

  it('never counts a credit-card payment as spending', () => {
    // The load-bearing case: an $800 card payment alongside $40 of real spend
    // must report $40, not $840. Getting this wrong inflates a month by the
    // entire card balance.
    const rows = [
      makeTransaction({ postedDate: '2026-03-02', amountMinor: -4000, categoryId: CAT.groceries }),
      makeTransaction({ postedDate: '2026-03-05', amountMinor: -80000, categoryId: CAT.transfer }),
    ];
    expect(summarizeMonth(rows, '2026-03', opts).spentMinor).toBe(4000);
  });

  it('does not let income in an expense category cancel out spending', () => {
    // The regression: with no rules installed, a paycheque lands in
    // Uncategorized (an expense category) and reads as a giant refund. The
    // headline used to sum outflows by sign while the breakdown netted per
    // category, so the dashboard showed "$3,015 spent" above an empty
    // breakdown. Only income-KIND rows count as income.
    const rows = [
      makeTransaction({ postedDate: '2026-03-02', amountMinor: -301521, categoryId: CAT.uncategorized }),
      makeTransaction({ postedDate: '2026-03-15', amountMinor: 509403, categoryId: CAT.uncategorized }),
    ];
    const summary = summarizeMonth(rows, '2026-03', opts);
    const breakdown = categoryBreakdown(rows, '2026-03', opts);
    expect(summary.spentMinor).toBe(breakdown.reduce((s, r) => s + r.spentMinor, 0));
  });

  it('keeps the headline and the breakdown equal, refunds included', () => {
    // Whatever the big number says was spent must be accounted for by the bars
    // beneath it — otherwise one of the two is lying.
    const rows = [
      makeTransaction({ postedDate: '2026-03-02', amountMinor: -50000, categoryId: CAT.groceries }),
      makeTransaction({ postedDate: '2026-03-04', amountMinor: -20000, categoryId: CAT.dining }),
      makeTransaction({ postedDate: '2026-03-09', amountMinor: 8000, categoryId: CAT.groceries }),
      makeTransaction({ postedDate: '2026-03-15', amountMinor: 500000, categoryId: CAT.income }),
      makeTransaction({ postedDate: '2026-03-20', amountMinor: -80000, categoryId: CAT.transfer }),
    ];
    const summary = summarizeMonth(rows, '2026-03', opts);
    const breakdownTotal = categoryBreakdown(rows, '2026-03', opts).reduce(
      (s, r) => s + r.spentMinor,
      0,
    );
    expect(summary.spentMinor).toBe(62000); // 700 spent less the 80 refund
    expect(breakdownTotal).toBe(summary.spentMinor);
    expect(summary.incomeMinor).toBe(500000);
  });

  it('returns zeroes for an empty month', () => {
    const s = summarizeMonth([], '2026-03', opts);
    expect(s).toEqual({
      month: '2026-03',
      spentMinor: 0,
      incomeMinor: 0,
      netMinor: 0,
      transactionCount: 0,
    });
  });
});

describe('categoryBreakdown', () => {
  it('rolls subcategories into their parent', () => {
    const rows = [
      makeTransaction({ postedDate: '2026-03-02', amountMinor: -1000, categoryId: CAT.dining }),
      makeTransaction({ postedDate: '2026-03-03', amountMinor: -500, categoryId: CAT.coffee }),
    ];
    const b = categoryBreakdown(rows, '2026-03', opts);
    expect(b).toHaveLength(1);
    expect(b[0]!.categoryId).toBe(CAT.dining);
    expect(b[0]!.spentMinor).toBe(1500);
  });

  it('lets a refund reduce the category it belongs to', () => {
    // A returned $80 jacket should un-spend $80, not appear as income.
    const rows = [
      makeTransaction({ postedDate: '2026-03-02', amountMinor: -10000, categoryId: CAT.groceries }),
      makeTransaction({ postedDate: '2026-03-09', amountMinor: 8000, categoryId: CAT.groceries }),
    ];
    const b = categoryBreakdown(rows, '2026-03', opts);
    expect(b[0]!.spentMinor).toBe(2000);
  });

  it('floors a category at zero when refunds exceed spend', () => {
    const rows = [
      makeTransaction({ postedDate: '2026-03-02', amountMinor: -1000, categoryId: CAT.groceries }),
      makeTransaction({ postedDate: '2026-03-09', amountMinor: 5000, categoryId: CAT.groceries }),
    ];
    expect(categoryBreakdown(rows, '2026-03', opts)[0]!.spentMinor).toBe(0);
  });

  it('computes shares that sum to one', () => {
    const rows = [
      makeTransaction({ postedDate: '2026-03-02', amountMinor: -7500, categoryId: CAT.groceries }),
      makeTransaction({ postedDate: '2026-03-03', amountMinor: -2500, categoryId: CAT.dining }),
    ];
    const b = categoryBreakdown(rows, '2026-03', opts);
    expect(b[0]!.share).toBeCloseTo(0.75);
    expect(b[1]!.share).toBeCloseTo(0.25);
    expect(b.reduce((s, r) => s + r.share, 0)).toBeCloseTo(1);
  });

  it('reports month-over-month deltas including drops to zero', () => {
    const rows = [
      makeTransaction({ postedDate: '2026-02-02', amountMinor: -5000, categoryId: CAT.groceries }),
      makeTransaction({ postedDate: '2026-02-03', amountMinor: -3000, categoryId: CAT.dining }),
      makeTransaction({ postedDate: '2026-03-02', amountMinor: -6000, categoryId: CAT.groceries }),
    ];
    const b = categoryBreakdown(rows, '2026-03', opts, '2026-02');
    const groceries = b.find((r) => r.categoryId === CAT.groceries)!;
    const dining = b.find((r) => r.categoryId === CAT.dining)!;
    expect(groceries.deltaMinor).toBe(1000);
    // Dining dropped to zero — it must still appear rather than vanish.
    expect(dining.spentMinor).toBe(0);
    expect(dining.deltaMinor).toBe(-3000);
  });

  it('excludes income and transfer categories', () => {
    const rows = [
      makeTransaction({ postedDate: '2026-03-02', amountMinor: -1000, categoryId: CAT.groceries }),
      makeTransaction({ postedDate: '2026-03-03', amountMinor: 500000, categoryId: CAT.income }),
      makeTransaction({ postedDate: '2026-03-04', amountMinor: -80000, categoryId: CAT.transfer }),
    ];
    const b = categoryBreakdown(rows, '2026-03', opts);
    expect(b.map((r) => r.categoryId)).toEqual([CAT.groceries]);
  });

  it('sorts by spend descending', () => {
    const rows = [
      makeTransaction({ postedDate: '2026-03-02', amountMinor: -1000, categoryId: CAT.groceries }),
      makeTransaction({ postedDate: '2026-03-03', amountMinor: -9000, categoryId: CAT.dining }),
    ];
    expect(categoryBreakdown(rows, '2026-03', opts).map((r) => r.categoryId)).toEqual([
      CAT.dining,
      CAT.groceries,
    ]);
  });
});

describe('monthlyTrend', () => {
  it('returns a point per requested month, zero-filled', () => {
    const rows = [
      makeTransaction({ postedDate: '2026-01-15', amountMinor: -1000, categoryId: CAT.groceries }),
      makeTransaction({ postedDate: '2026-03-15', amountMinor: -3000, categoryId: CAT.groceries }),
    ];
    const t = monthlyTrend(rows, ['2026-01', '2026-02', '2026-03'], opts);
    expect(t.map((p) => p.spentMinor)).toEqual([1000, 0, 3000]);
  });

  it('agrees with summarizeMonth for every month', () => {
    // The trend used to bucket purely by sign, so a refund read as income here
    // while reducing its category in the breakdown — the same month reported
    // two different ways depending on which chart you looked at.
    const rows = [
      makeTransaction({ postedDate: '2026-01-15', amountMinor: -1000, categoryId: CAT.groceries }),
      makeTransaction({ postedDate: '2026-02-10', amountMinor: -5000, categoryId: CAT.groceries }),
      makeTransaction({ postedDate: '2026-02-18', amountMinor: 2000, categoryId: CAT.groceries }),
      makeTransaction({ postedDate: '2026-02-20', amountMinor: 400000, categoryId: CAT.income }),
      makeTransaction({ postedDate: '2026-03-01', amountMinor: -80000, categoryId: CAT.transfer }),
    ];
    const months = ['2026-01', '2026-02', '2026-03'] as const;
    const trend = monthlyTrend(rows, months, opts);

    months.forEach((month, i) => {
      const summary = summarizeMonth(rows, month, opts);
      expect(trend[i]!.spentMinor).toBe(summary.spentMinor);
      expect(trend[i]!.incomeMinor).toBe(summary.incomeMinor);
      expect(trend[i]!.netMinor).toBe(summary.netMinor);
    });

    // Specifically: February's $20 refund reduces spend and is NOT income.
    expect(trend[1]!.spentMinor).toBe(3000);
    expect(trend[1]!.incomeMinor).toBe(400000);
  });

  it('tracks income and net separately', () => {
    const rows = [
      makeTransaction({ postedDate: '2026-03-01', amountMinor: 500000, categoryId: CAT.income }),
      makeTransaction({ postedDate: '2026-03-02', amountMinor: -200000, categoryId: CAT.groceries }),
    ];
    const [p] = monthlyTrend(rows, ['2026-03'], opts);
    expect(p!.incomeMinor).toBe(500000);
    expect(p!.spentMinor).toBe(200000);
    expect(p!.netMinor).toBe(300000);
  });
});

describe('topMerchants', () => {
  it('aggregates by merchant key with totals, counts and averages', () => {
    const rows = [
      makeTransaction({ postedDate: '2026-03-01', amountMinor: -500, descriptionRaw: 'STARBUCKS #1', categoryId: CAT.coffee }),
      makeTransaction({ postedDate: '2026-03-05', amountMinor: -700, descriptionRaw: 'STARBUCKS #2', categoryId: CAT.coffee }),
      makeTransaction({ postedDate: '2026-03-06', amountMinor: -9000, descriptionRaw: 'KROGER', categoryId: CAT.groceries }),
    ];
    const m = topMerchants(rows, { ...opts, month: '2026-03' });
    expect(m[0]!.merchantKey).toBe('KROGER');
    const starbucks = m.find((r) => r.merchantKey === 'STARBUCKS')!;
    expect(starbucks.count).toBe(2);
    expect(starbucks.totalMinor).toBe(1200);
    expect(starbucks.averageMinor).toBe(600);
    expect(starbucks.firstSeen).toBe('2026-03-01');
    expect(starbucks.lastSeen).toBe('2026-03-05');
  });

  it('ignores income rows', () => {
    const rows = [
      makeTransaction({ amountMinor: 500000, descriptionRaw: 'PAYCHECK', categoryId: CAT.income }),
      makeTransaction({ amountMinor: -100, descriptionRaw: 'KROGER', categoryId: CAT.groceries }),
    ];
    expect(topMerchants(rows, opts).map((r) => r.merchantKey)).toEqual(['KROGER']);
  });

  it('honours the limit', () => {
    const rows = Array.from({ length: 20 }, (_, i) =>
      makeTransaction({ amountMinor: -(i + 1) * 100, descriptionRaw: `SHOP ${i}`, categoryId: CAT.groceries }),
    );
    expect(topMerchants(rows, { ...opts, limit: 5 })).toHaveLength(5);
  });
});

describe('compareMonths', () => {
  it('reports the delta and ratio', () => {
    const rows = [
      makeTransaction({ postedDate: '2026-02-05', amountMinor: -10000, categoryId: CAT.groceries }),
      makeTransaction({ postedDate: '2026-03-05', amountMinor: -12000, categoryId: CAT.groceries }),
    ];
    const c = compareMonths(rows, '2026-03', '2026-02', opts);
    expect(c.spentDeltaMinor).toBe(2000);
    expect(c.spentDeltaRatio).toBeCloseTo(0.2);
  });

  it('returns a null ratio when the baseline month had no spend', () => {
    // "Up ∞%" from zero is noise, so the UI needs to be told there is no ratio.
    const rows = [makeTransaction({ postedDate: '2026-03-05', amountMinor: -12000, categoryId: CAT.groceries })];
    expect(compareMonths(rows, '2026-03', '2026-02', opts).spentDeltaRatio).toBeNull();
  });
});
