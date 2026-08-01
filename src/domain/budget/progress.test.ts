import { describe, it, expect, beforeEach } from 'vitest';
import {
  spendFor,
  budgetProgress,
  allBudgetProgress,
  budgetsForMonth,
  limitForMonth,
  rolloverInto,
  alertsFor,
  categoryFamily,
} from './progress';
import { CAT, makeTransaction, resetFactories, standardCategories } from '@/test/factories';
import type { Budget } from '@/domain/types';

const categories = standardCategories();
const ctx = { categories, today: '2026-03-15' };

beforeEach(resetFactories);

function budget(over: Partial<Budget> = {}): Budget {
  return {
    id: 'b1',
    categoryId: CAT.groceries,
    limitMinor: 40000,
    effectiveFrom: '2026-01',
    rollover: false,
    warnThreshold: 0.8,
    createdAt: 0,
    updatedAt: 0,
    ...over,
  };
}

describe('effective dating', () => {
  it('applies only from its start month', () => {
    const b = budget({ effectiveFrom: '2026-02' });
    expect(limitForMonth(b, '2026-01')).toBeNull();
    expect(limitForMonth(b, '2026-02')).toBe(40000);
  });

  it('stops at its exclusive end month', () => {
    const b = budget({ effectiveFrom: '2026-01', effectiveTo: '2026-03' });
    expect(limitForMonth(b, '2026-02')).toBe(40000);
    expect(limitForMonth(b, '2026-03')).toBeNull();
  });

  it('keeps history truthful when a limit is edited', () => {
    // Editing a limit closes the old row and opens a new one, so January still
    // reports the limit January actually had.
    const rows = [
      budget({ id: 'old', limitMinor: 30000, effectiveFrom: '2026-01', effectiveTo: '2026-03' }),
      budget({ id: 'new', limitMinor: 50000, effectiveFrom: '2026-03' }),
    ];
    expect(budgetsForMonth(rows, '2026-01')[0]!.limitMinor).toBe(30000);
    expect(budgetsForMonth(rows, '2026-03')[0]!.limitMinor).toBe(50000);
  });

  it('returns at most one budget per category', () => {
    const rows = [
      budget({ id: 'a', effectiveFrom: '2026-01' }),
      budget({ id: 'b', effectiveFrom: '2026-02' }),
    ];
    const applicable = budgetsForMonth(rows, '2026-03');
    expect(applicable).toHaveLength(1);
    expect(applicable[0]!.id).toBe('b');
  });
});

describe('spendFor', () => {
  it('sums outflows in the month', () => {
    const rows = [
      makeTransaction({ postedDate: '2026-03-02', amountMinor: -12000, categoryId: CAT.groceries }),
      makeTransaction({ postedDate: '2026-03-20', amountMinor: -8000, categoryId: CAT.groceries }),
      makeTransaction({ postedDate: '2026-02-20', amountMinor: -99000, categoryId: CAT.groceries }),
    ];
    expect(spendFor(rows, CAT.groceries, '2026-03', ctx)).toBe(20000);
  });

  it('rolls subcategories into the parent', () => {
    const rows = [
      makeTransaction({ postedDate: '2026-03-02', amountMinor: -3000, categoryId: CAT.dining }),
      makeTransaction({ postedDate: '2026-03-03', amountMinor: -500, categoryId: CAT.coffee }),
    ];
    expect(spendFor(rows, CAT.dining, '2026-03', ctx)).toBe(3500);
  });

  it('lets a refund reduce spend', () => {
    const rows = [
      makeTransaction({ postedDate: '2026-03-02', amountMinor: -10000, categoryId: CAT.groceries }),
      makeTransaction({ postedDate: '2026-03-09', amountMinor: 8000, categoryId: CAT.groceries }),
    ];
    expect(spendFor(rows, CAT.groceries, '2026-03', ctx)).toBe(2000);
  });

  it('floors at zero when refunds exceed spend', () => {
    const rows = [
      makeTransaction({ postedDate: '2026-03-02', amountMinor: -1000, categoryId: CAT.groceries }),
      makeTransaction({ postedDate: '2026-03-09', amountMinor: 9000, categoryId: CAT.groceries }),
    ];
    expect(spendFor(rows, CAT.groceries, '2026-03', ctx)).toBe(0);
  });

  it('ignores excluded and deleted rows', () => {
    const rows = [
      makeTransaction({ postedDate: '2026-03-02', amountMinor: -5000, categoryId: CAT.groceries }),
      makeTransaction({ postedDate: '2026-03-03', amountMinor: -5000, categoryId: CAT.groceries, excluded: true }),
      makeTransaction({ postedDate: '2026-03-04', amountMinor: -5000, categoryId: CAT.groceries, deletedAt: 1 }),
    ];
    expect(spendFor(rows, CAT.groceries, '2026-03', ctx)).toBe(5000);
  });

  it('never counts a transfer', () => {
    // A card payment is not new spending — counting it would blow every budget
    // the moment a card is paid off.
    const rows = [makeTransaction({ postedDate: '2026-03-02', amountMinor: -80000, categoryId: CAT.transfer })];
    expect(spendFor(rows, CAT.transfer, '2026-03', ctx)).toBe(0);
  });

  it('builds the category family', () => {
    expect([...categoryFamily(categories, CAT.dining)].sort()).toEqual([CAT.coffee, CAT.dining].sort());
  });
});

describe('budgetProgress', () => {
  const rows = [makeTransaction({ postedDate: '2026-03-05', amountMinor: -20000, categoryId: CAT.groceries })];

  it('reports spend, remaining and ratio', () => {
    const p = budgetProgress(budget(), '2026-03', rows, ctx)!;
    expect(p.spentMinor).toBe(20000);
    expect(p.remainingMinor).toBe(20000);
    expect(p.ratio).toBeCloseTo(0.5);
  });

  it('projects the month-end pace from the days elapsed', () => {
    // $200 by the 15th of a 31-day month projects to about $413.
    const p = budgetProgress(budget(), '2026-03', rows, ctx)!;
    expect(p.daysElapsed).toBe(15);
    expect(p.daysInMonth).toBe(31);
    expect(p.paceMinor).toBe(41333);
  });

  it('treats a past month as fully elapsed', () => {
    const past = [makeTransaction({ postedDate: '2026-01-05', amountMinor: -10000, categoryId: CAT.groceries })];
    const p = budgetProgress(budget(), '2026-01', past, ctx)!;
    expect(p.daysElapsed).toBe(31);
    expect(p.paceMinor).toBe(10000);
  });

  it('returns null for a month the budget does not cover', () => {
    expect(budgetProgress(budget({ effectiveFrom: '2026-06' }), '2026-03', rows, ctx)).toBeNull();
  });
});

describe('alert levels', () => {
  const spend = (minor: number, day = '05') => [
    makeTransaction({ postedDate: `2026-03-${day}`, amountMinor: -minor, categoryId: CAT.groceries }),
  ];

  it('is quiet below the threshold', () => {
    expect(budgetProgress(budget(), '2026-03', spend(10000), ctx)!.level).toBeNull();
  });

  it('warns at 80 per cent', () => {
    expect(budgetProgress(budget(), '2026-03', spend(32000), ctx)!.level).toBe('warn');
  });

  it('reports over at 100 per cent', () => {
    expect(budgetProgress(budget(), '2026-03', spend(40000), ctx)!.level).toBe('over');
  });

  it('warns on a projected overspend once the month is under way', () => {
    // $220 by the 15th of a 31-day month projects to $454 against a $400 limit —
    // 13% over, so the pace rule fires even though only 55% is actually spent.
    const p = budgetProgress(budget(), '2026-03', spend(22000), ctx)!;
    expect(p.paceMinor).toBe(45467);
    expect(p.ratio).toBeLessThan(0.8);
    expect(p.level).toBe('warn');
  });

  it('tolerates a projection only marginally over the limit', () => {
    // $200 by the 15th projects to $413 — 3% over. Warning on that would make
    // the alert meaningless, since almost any month drifts a few percent.
    const p = budgetProgress(budget(), '2026-03', spend(20000), ctx)!;
    expect(p.paceMinor).toBeGreaterThan(p.effectiveLimitMinor);
    expect(p.level).toBeNull();
  });

  it('does not shout about pace early in the month', () => {
    // One big grocery run on the 2nd projects absurdly high; warning then would
    // be noise, so the pace rule waits until the 7th.
    const early = { categories, today: '2026-03-02' };
    const p = budgetProgress(budget(), '2026-03', spend(10000, '02'), early)!;
    expect(p.paceMinor).toBeGreaterThan(p.effectiveLimitMinor);
    expect(p.level).toBeNull();
  });

  it('handles a zero limit without dividing by zero', () => {
    const p = budgetProgress(budget({ limitMinor: 0 }), '2026-03', spend(100), ctx)!;
    expect(p.ratio).toBe(Infinity);
    expect(p.level).toBe('over');
  });
});

describe('rollover', () => {
  const rows = [
    makeTransaction({ postedDate: '2026-01-05', amountMinor: -30000, categoryId: CAT.groceries }),
    makeTransaction({ postedDate: '2026-02-05', amountMinor: -35000, categoryId: CAT.groceries }),
  ];

  it('is zero when disabled', () => {
    expect(rolloverInto(budget({ rollover: false }), '2026-03', rows, ctx)).toBe(0);
  });

  it('carries unspent budget forward', () => {
    // January: 400 limit, 300 spent -> 100 carried into February.
    const b = budget({ rollover: true });
    expect(rolloverInto(b, '2026-02', rows, ctx)).toBe(10000);
  });

  it('chains across several months', () => {
    // Jan leaves 100; Feb has 400 + 100 = 500 limit and spends 350, leaving 150.
    const b = budget({ rollover: true });
    expect(rolloverInto(b, '2026-03', rows, ctx)).toBe(15000);
    const p = budgetProgress(b, '2026-03', rows, ctx)!;
    expect(p.effectiveLimitMinor).toBe(55000);
  });

  it('clamps negative carryover at one month of limit', () => {
    // One catastrophic month must not zero the budget out forever.
    const blowout = [
      makeTransaction({ postedDate: '2026-01-05', amountMinor: -500000, categoryId: CAT.groceries }),
    ];
    const b = budget({ rollover: true });
    expect(rolloverInto(b, '2026-02', blowout, ctx)).toBe(-40000);
  });

  it('starts from zero in the budget\'s first month', () => {
    expect(rolloverInto(budget({ rollover: true, effectiveFrom: '2026-03' }), '2026-03', rows, ctx)).toBe(0);
  });
});

describe('alertsFor', () => {
  const rows = [makeTransaction({ postedDate: '2026-03-05', amountMinor: -45000, categoryId: CAT.groceries })];

  it('produces deterministic, idempotent ids', () => {
    // Re-evaluating after every write must not re-notify. Same inputs, same id.
    const progress = allBudgetProgress([budget()], '2026-03', rows, ctx);
    const first = alertsFor(progress);
    const second = alertsFor(allBudgetProgress([budget()], '2026-03', rows, ctx));
    expect(first.map((a) => a.id)).toEqual(second.map((a) => a.id));
    expect(first[0]!.id).toBe('budget:b1:2026-03:over');
  });

  it('escalates from warn to over as a new alert', () => {
    const warn = alertsFor(
      allBudgetProgress(
        [budget()],
        '2026-03',
        [makeTransaction({ postedDate: '2026-03-05', amountMinor: -33000, categoryId: CAT.groceries })],
        ctx,
      ),
    );
    const over = alertsFor(allBudgetProgress([budget()], '2026-03', rows, ctx));
    expect(warn[0]!.id).not.toBe(over[0]!.id);
    expect(warn[0]!.level).toBe('warn');
    expect(over[0]!.level).toBe('over');
  });

  it('says how far over budget in plain money', () => {
    const alerts = alertsFor(allBudgetProgress([budget()], '2026-03', rows, ctx));
    expect(alerts[0]!.body).toContain('$50.00 over');
  });

  it('produces nothing when everything is on track', () => {
    const calm = [makeTransaction({ postedDate: '2026-03-05', amountMinor: -1000, categoryId: CAT.groceries })];
    expect(alertsFor(allBudgetProgress([budget()], '2026-03', calm, ctx))).toHaveLength(0);
  });
});

describe('allBudgetProgress', () => {
  it('sorts by how close to the limit each is', () => {
    const budgets = [
      budget({ id: 'g', categoryId: CAT.groceries, limitMinor: 40000 }),
      budget({ id: 'd', categoryId: CAT.dining, limitMinor: 20000 }),
    ];
    const rows = [
      makeTransaction({ postedDate: '2026-03-02', amountMinor: -4000, categoryId: CAT.groceries }),
      makeTransaction({ postedDate: '2026-03-03', amountMinor: -18000, categoryId: CAT.dining }),
    ];
    expect(allBudgetProgress(budgets, '2026-03', rows, ctx).map((p) => p.budgetId)).toEqual(['d', 'g']);
  });
});
