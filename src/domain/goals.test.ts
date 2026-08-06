import { describe, it, expect } from 'vitest';
import { goalProgress, byGoalOrder } from './goals';
import type { Account, BalanceSnapshot, Goal } from './types';

function account(id: string, type: Account['type'] = 'savings'): Account {
  return { id, name: id, type, currency: 'USD', archived: false, createdAt: 0, updatedAt: 0 };
}

function snap(accountId: string, asOf: string, balanceMinor: number): BalanceSnapshot {
  return { id: `${accountId}:${asOf}`, accountId, asOf, balanceMinor, createdAt: 0, updatedAt: 0 };
}

function goal(over: Partial<Goal> = {}): Goal {
  return {
    id: 'goal-1',
    name: 'Emergency fund',
    kind: 'savings',
    targetMinor: 1000000,
    accountIds: ['sav'],
    sortOrder: 0,
    archived: false,
    createdAt: 0,
    updatedAt: 0,
    ...over,
  };
}

describe('savings goals', () => {
  it('measures the balance against the target', () => {
    const p = goalProgress(goal(), [account('sav')], [snap('sav', '2026-03-01', 250000)], '2026-03-31');
    expect(p.currentMinor).toBe(250000);
    expect(p.remainingMinor).toBe(750000);
    expect(p.ratio).toBeCloseTo(0.25);
    expect(p.done).toBe(false);
  });

  it('sums every account the goal points at', () => {
    const p = goalProgress(
      goal({ accountIds: ['sav', 'sav2'] }),
      [account('sav'), account('sav2')],
      [snap('sav', '2026-03-01', 250000), snap('sav2', '2026-03-01', 750000)],
      '2026-03-31',
    );
    expect(p.currentMinor).toBe(1000000);
    expect(p.done).toBe(true);
    expect(p.ratio).toBe(1);
  });

  it('never reports more than complete', () => {
    const p = goalProgress(goal(), [account('sav')], [snap('sav', '2026-03-01', 5000000)], '2026-03-31');
    expect(p.ratio).toBe(1);
    expect(p.remainingMinor).toBe(0);
  });

  it('counts accounts it has no balance for, rather than treating them as zero', () => {
    const p = goalProgress(
      goal({ accountIds: ['sav', 'sav2'] }),
      [account('sav'), account('sav2')],
      [snap('sav', '2026-03-01', 250000)],
      '2026-03-31',
    );
    expect(p.currentMinor).toBe(250000);
    expect(p.missingCount).toBe(1);
  });
});

describe('debt payoff goals', () => {
  /*
   * A payoff counts DOWN. Progress is how much of the original debt is gone, so
   * one progress bar serves both kinds and neither ever renders backwards.
   */
  it('measures how much of the original debt has been cleared', () => {
    const p = goalProgress(
      goal({ kind: 'debt-payoff', accountIds: ['card'], targetMinor: 0, startingMinor: 500000 }),
      [account('card', 'credit')],
      [snap('card', '2026-03-01', 200000)],
      '2026-03-31',
    );
    expect(p.currentMinor).toBe(300000);
    expect(p.targetMinor).toBe(500000);
    expect(p.ratio).toBeCloseTo(0.6);
    expect(p.done).toBe(false);
  });

  it('is done when the balance reaches the target', () => {
    const p = goalProgress(
      goal({ kind: 'debt-payoff', accountIds: ['card'], targetMinor: 0, startingMinor: 500000 }),
      [account('card', 'credit')],
      [snap('card', '2026-03-01', 0)],
      '2026-03-31',
    );
    expect(p.done).toBe(true);
    expect(p.ratio).toBe(1);
  });

  // Without a starting point there is no denominator; today's balance becomes
  // the origin so the bar reads 0% rather than dividing by zero.
  it('falls back to today as the origin when no starting balance was given', () => {
    const p = goalProgress(
      goal({ kind: 'debt-payoff', accountIds: ['card'], targetMinor: 0 }),
      [account('card', 'credit')],
      [snap('card', '2026-03-01', 200000)],
      '2026-03-31',
    );
    expect(p.currentMinor).toBe(0);
    expect(p.targetMinor).toBe(200000);
    expect(p.ratio).toBe(0);
  });
});

describe('pace', () => {
  it('splits what is left across the months remaining', () => {
    const p = goalProgress(
      goal({ targetMinor: 1200000, targetDate: '2026-12-31' }),
      [account('sav')],
      [snap('sav', '2026-01-01', 0)],
      '2026-01-01',
    );
    expect(p.daysLeft).toBe(364);
    expect(p.perMonthMinor).toBe(100000);
  });

  it('asks for the whole remainder when the date is nearly here', () => {
    const p = goalProgress(
      goal({ targetMinor: 100000, targetDate: '2026-01-10' }),
      [account('sav')],
      [snap('sav', '2026-01-01', 0)],
      '2026-01-01',
    );
    expect(p.perMonthMinor).toBe(100000);
  });

  it('has no pace once the goal is met or the date has passed', () => {
    const met = goalProgress(
      goal({ targetMinor: 100000, targetDate: '2026-12-31' }),
      [account('sav')],
      [snap('sav', '2026-01-01', 100000)],
      '2026-01-01',
    );
    expect(met.perMonthMinor).toBeNull();

    const late = goalProgress(
      goal({ targetMinor: 100000, targetDate: '2025-12-31' }),
      [account('sav')],
      [snap('sav', '2026-01-01', 0)],
      '2026-01-01',
    );
    expect(late.daysLeft).toBeLessThan(0);
    expect(late.perMonthMinor).toBeNull();
  });

  it('has no ratio when the target is zero rather than dividing by it', () => {
    const p = goalProgress(
      goal({ targetMinor: 0 }),
      [account('sav')],
      [snap('sav', '2026-01-01', 0)],
      '2026-01-01',
    );
    expect(p.ratio).toBeNull();
    expect(p.done).toBe(false);
  });
});

describe('ordering', () => {
  it('sinks finished goals below live ones', () => {
    const a = goalProgress(goal({ id: 'a', sortOrder: 1 }), [account('sav')], [snap('sav', '2026-01-01', 0)]);
    const b = goalProgress(
      goal({ id: 'b', sortOrder: 0, targetMinor: 100 }),
      [account('sav')],
      [snap('sav', '2026-01-01', 500)],
    );
    expect([b, a].sort(byGoalOrder).map((p) => p.goal.id)).toEqual(['a', 'b']);
  });
});
