import { describe, it, expect } from 'vitest';
import {
  balancesAsOf,
  byDisplayOrder,
  countsTowardNetWorth,
  isLiability,
  isStale,
  netWorthAt,
  netWorthContribution,
  netWorthSeries,
  splitByCurrency,
  stalenessDays,
  STALE_AFTER_DAYS,
} from './accounts';
import type { Account, BalanceSnapshot } from './types';

function account(over: Partial<Account> = {}): Account {
  return {
    id: 'acc-1',
    name: 'Checking',
    type: 'checking',
    currency: 'USD',
    archived: false,
    createdAt: 0,
    updatedAt: 0,
    ...over,
  };
}

function snap(accountId: string, asOf: string, balanceMinor: number): BalanceSnapshot {
  return { id: `${accountId}:${asOf}`, accountId, asOf, balanceMinor, createdAt: 0, updatedAt: 0 };
}

describe('liabilities', () => {
  it('treats credit cards and loans as debts by default', () => {
    expect(isLiability(account({ type: 'credit' }))).toBe(true);
    expect(isLiability(account({ type: 'loan' }))).toBe(true);
    expect(isLiability(account({ type: 'checking' }))).toBe(false);
    expect(isLiability(account({ type: 'investment' }))).toBe(false);
    expect(isLiability(account({ type: 'property' }))).toBe(false);
  });

  it('lets a single account override its type', () => {
    expect(isLiability(account({ type: 'loan', isLiability: false }))).toBe(false);
    expect(isLiability(account({ type: 'other', isLiability: true }))).toBe(true);
  });

  /*
   * The whole reason this module exists. A card balance is entered the way the
   * statement shows it — a positive number — and only this function may negate
   * it. Storing debts negative would make net worth RISE as debt grows.
   */
  it('subtracts a debt entered as a positive statement figure', () => {
    expect(netWorthContribution(account({ type: 'credit' }), 120000)).toBe(-120000);
    expect(netWorthContribution(account({ type: 'checking' }), 120000)).toBe(120000);
  });

  it('excludes archived and opted-out accounts', () => {
    expect(countsTowardNetWorth(account())).toBe(true);
    expect(countsTowardNetWorth(account({ archived: true }))).toBe(false);
    expect(countsTowardNetWorth(account({ includeInNetWorth: false }))).toBe(false);
  });
});

describe('balancesAsOf', () => {
  it('carries the last observation forward across a gap', () => {
    const snaps = [snap('a', '2026-01-31', 100000), snap('a', '2026-03-31', 150000)];
    expect(balancesAsOf(snaps, '2026-02-28').get('a')?.balanceMinor).toBe(100000);
    expect(balancesAsOf(snaps, '2026-03-31').get('a')?.balanceMinor).toBe(150000);
    expect(balancesAsOf(snaps, '2026-06-30').get('a')?.balanceMinor).toBe(150000);
  });

  it('knows nothing before the first snapshot', () => {
    expect(balancesAsOf([snap('a', '2026-03-31', 150000)], '2026-01-31').has('a')).toBe(false);
  });
});

describe('netWorthAt', () => {
  const accounts = [
    account({ id: 'chk', type: 'checking' }),
    account({ id: 'card', name: 'Card', type: 'credit' }),
  ];

  it('nets assets against liabilities', () => {
    const point = netWorthAt(
      accounts,
      [snap('chk', '2026-03-31', 500000), snap('card', '2026-03-31', 120000)],
      '2026-03-31',
    );
    expect(point.assetsMinor).toBe(500000);
    expect(point.liabilitiesMinor).toBe(120000);
    expect(point.netMinor).toBe(380000);
    expect(point.missingAccountIds).toEqual([]);
  });

  /*
   * A zero here would draw a line to the origin and read as "you had nothing",
   * which is a different claim from "this app did not know yet".
   */
  it('reports null, never zero, before anything was recorded', () => {
    const point = netWorthAt(accounts, [], '2026-03-31');
    expect(point.netMinor).toBeNull();
    expect(point.missingAccountIds).toEqual(['chk', 'card']);
  });

  it('reports which accounts it is missing and how stale the rest are', () => {
    const point = netWorthAt(accounts, [snap('chk', '2026-01-31', 500000)], '2026-03-31');
    expect(point.netMinor).toBe(500000);
    expect(point.missingAccountIds).toEqual(['card']);
    expect(point.oldestContributingAsOf).toBe('2026-01-31');
  });

  it('ignores accounts that opted out of net worth', () => {
    const point = netWorthAt(
      [...accounts, account({ id: 'x', type: 'checking', includeInNetWorth: false })],
      [snap('chk', '2026-03-31', 100000), snap('x', '2026-03-31', 999999)],
      '2026-03-31',
    );
    expect(point.netMinor).toBe(100000);
  });

  it('builds a series that survives gaps in the middle', () => {
    const series = netWorthSeries(
      [account({ id: 'chk' })],
      [snap('chk', '2026-01-31', 100000), snap('chk', '2026-04-30', 130000)],
      ['2025-12-31', '2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30'],
    );
    expect(series.map((p) => p.netMinor)).toEqual([null, 100000, 100000, 100000, 130000]);
  });
});

describe('staleness', () => {
  it('measures from the newest snapshot', () => {
    expect(stalenessDays('a', [snap('a', '2026-03-01', 1), snap('a', '2026-03-20', 1)], '2026-03-31')).toBe(11);
  });

  it('is null when an account has never been recorded, and that counts as stale', () => {
    expect(stalenessDays('a', [], '2026-03-31')).toBeNull();
    expect(isStale(null)).toBe(true);
  });

  it('does not flag an account updated within the last statement cycle', () => {
    expect(isStale(STALE_AFTER_DAYS)).toBe(false);
    expect(isStale(STALE_AFTER_DAYS + 1)).toBe(true);
  });
});

describe('currencies', () => {
  /*
   * No network means no exchange rates. Silently folding EUR into a USD total
   * gives a wrong number that looks right.
   */
  it('separates accounts the total cannot include', () => {
    const { included, excluded } = splitByCurrency(
      [account({ id: 'a' }), account({ id: 'b', currency: 'EUR' })],
      'USD',
    );
    expect(included.map((a) => a.id)).toEqual(['a']);
    expect(excluded.map((a) => a.id)).toEqual(['b']);
  });
});

describe('ordering', () => {
  it('sinks archived accounts and breaks every tie', () => {
    const rows = [
      account({ id: '3', name: 'Zed', sortOrder: 1 }),
      account({ id: '1', name: 'Old', archived: true, sortOrder: 0 }),
      account({ id: '2', name: 'Alpha', sortOrder: 1 }),
    ];
    expect([...rows].sort(byDisplayOrder).map((a) => a.id)).toEqual(['2', '3', '1']);
  });
});
