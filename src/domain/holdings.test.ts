import { describe, it, expect } from 'vitest';
import {
  formatQuantity,
  holdingValueMinor,
  parseQuantity,
  portfolioTotals,
  priceAgeDays,
} from './holdings';
import type { Holding } from './types';

function holding(over: Partial<Holding> = {}): Holding {
  return {
    id: 'h-1',
    accountId: 'acc-1',
    name: 'Vanguard Total Market',
    symbol: 'VTI',
    quantityMilli: 10_000,
    priceMinor: 28000,
    priceAsOf: '2026-03-31',
    archived: false,
    createdAt: 0,
    updatedAt: 0,
    ...over,
  };
}

describe('quantity parsing', () => {
  it('reads whole and fractional shares', () => {
    expect(parseQuantity('10')).toBe(10_000);
    expect(parseQuantity('10.5')).toBe(10_500);
    expect(parseQuantity('0.007')).toBe(7);
    expect(parseQuantity('.5')).toBe(500);
  });

  /*
   * The reason this is parsed as a string: parseFloat('0.007') * 1000 is
   * 7.000000000000001, and a float that is almost an integer is still not one.
   */
  it('does not go through floating point', () => {
    expect(Number.isInteger(parseQuantity('0.007'))).toBe(true);
    expect(Number.isInteger(parseQuantity('123.456'))).toBe(true);
  });

  it('truncates past thousandths rather than rounding silently', () => {
    expect(parseQuantity('1.23456')).toBe(1_234);
  });

  it('rejects anything that is not a plain number', () => {
    expect(parseQuantity('')).toBeNull();
    expect(parseQuantity('abc')).toBeNull();
    expect(parseQuantity('-5')).toBeNull();
    expect(parseQuantity('1e3')).toBeNull();
  });

  it('round-trips through the formatter', () => {
    for (const s of ['10', '10.5', '0.007', '123.456']) {
      expect(formatQuantity(parseQuantity(s)!)).toBe(s === '.5' ? '0.5' : s);
    }
  });
});

describe('value', () => {
  it('is quantity times price, rounded once at the end', () => {
    expect(holdingValueMinor({ quantityMilli: 10_000, priceMinor: 28000 })).toBe(280000);
    expect(holdingValueMinor({ quantityMilli: 1_500, priceMinor: 33333 })).toBe(50000);
  });

  it('handles a fractional share without drifting', () => {
    expect(holdingValueMinor({ quantityMilli: 7, priceMinor: 100000 })).toBe(700);
  });
});

describe('portfolio totals', () => {
  it('sums live holdings and skips archived ones', () => {
    const totals = portfolioTotals([
      holding({ id: 'a' }),
      holding({ id: 'b', quantityMilli: 5_000, priceMinor: 10000 }),
      holding({ id: 'c', archived: true, quantityMilli: 999_000 }),
    ]);
    expect(totals.valueMinor).toBe(280000 + 50000);
    expect(totals.count).toBe(2);
  });

  /*
   * A gain computed from a partial cost basis compares the whole portfolio's
   * value against part of its cost, which overstates the return wildly. Showing
   * nothing is the honest answer.
   */
  it('reports no gain unless every holding has a cost basis', () => {
    const partial = portfolioTotals([
      holding({ id: 'a', costBasisMinor: 200000 }),
      holding({ id: 'b' }),
    ]);
    expect(partial.gainMinor).toBeNull();

    const complete = portfolioTotals([
      holding({ id: 'a', costBasisMinor: 200000 }),
      holding({ id: 'b', quantityMilli: 5_000, priceMinor: 10000, costBasisMinor: 40000 }),
    ]);
    expect(complete.gainMinor).toBe(280000 + 50000 - 240000);
  });

  it('dates the portfolio by its stalest price, not its freshest', () => {
    const totals = portfolioTotals([
      holding({ id: 'a', priceAsOf: '2026-03-31' }),
      holding({ id: 'b', priceAsOf: '2025-11-01' }),
    ]);
    expect(totals.asOf).toBe('2025-11-01');
    expect(priceAgeDays([holding({ priceAsOf: '2026-03-01' })], '2026-03-31')).toBe(30);
  });

  it('is empty rather than zero-valued when there is nothing to total', () => {
    const totals = portfolioTotals([]);
    expect(totals.valueMinor).toBe(0);
    expect(totals.gainMinor).toBeNull();
    expect(totals.asOf).toBeNull();
    expect(priceAgeDays([])).toBeNull();
  });
});
