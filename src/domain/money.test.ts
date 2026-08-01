import { describe, it, expect } from 'vitest';
import {
  parseMoney,
  parseMoneyToMinor,
  formatMoney,
  formatAbsMoney,
  minorToInputString,
  sumMinor,
  amountsWithin,
  absMinor,
  ratio,
} from './money';

describe('parseMoney', () => {
  it('never routes through floating point', () => {
    // The regression this whole module exists to prevent:
    // parseFloat('12.34') * 100 === 1233.9999999999998
    expect(parseMoneyToMinor('12.34')).toBe(1234);
    expect(parseMoneyToMinor('1.10')).toBe(110);
    expect(parseMoneyToMinor('0.07')).toBe(7);
    expect(parseMoneyToMinor('29.29')).toBe(2929);
    expect(parseMoneyToMinor('8.61')).toBe(861);
  });

  it.each([
    ['12.34', 1234],
    ['-12.34', -1234],
    ['+12.34', 1234],
    ['$1,234.56', 123456],
    ['1,234.56', 123456],
    ['1234.56', 123456],
    ['1234', 123400],
    ['1,234', 123400],
    ['1,234,567', 123456700],
    ['0', 0],
    ['0.00', 0],
    ['.99', 99],
    ['1.5', 150],
    ['(45.00)', -4500],
    ['($45.00)', -4500],
    ['45.00-', -4500],
    ['-45.00', -4500],
    ['  12.34  ', 1234],
    ['USD 12.34', 1234],
    ['12.34 USD', 1234],
    ['12.34 CR', 1234],
    ['12.34 DR', -1234],
    ['$-12.34', -1234],
    ['€12,34', 1234],
    ['1.234,56', 123456],
    ['0.500', 50],
    ['12.345', 1234],
  ])('parses %s -> %d', (input, expected) => {
    const r = parseMoney(input);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.value).toBe(expected);
  });

  it.each(['', '   ', null, undefined])('reports empty for %s', (input) => {
    const r = parseMoney(input as string);
    expect(r).toEqual({ ok: false, reason: 'empty' });
  });

  it.each(['N/A', 'abc', '--', 'PENDING', '12.3.4.5.6a'])('rejects %s', (input) => {
    const r = parseMoney(input);
    expect(r.ok).toBe(false);
  });

  it('rejects rather than coercing, so bad rows land in the import error list', () => {
    // A silently-zeroed row is worse than a rejected one: totals go wrong and
    // nothing in the app can tell.
    expect(parseMoneyToMinor('N/A')).toBeNull();
    expect(parseMoneyToMinor('')).toBeNull();
  });

  it('handles numeric input without float drift', () => {
    expect(parseMoney(12.34)).toEqual({ ok: true, value: 1234 });
    expect(parseMoney(0.1 + 0.2)).toEqual({ ok: true, value: 30 });
    expect(parseMoney(-45)).toEqual({ ok: true, value: -4500 });
  });

  it('double-negates parens plus a leading minus back to positive', () => {
    expect(parseMoneyToMinor('(-45.00)')).toBe(4500);
  });

  it('round-trips format(parse(x)) for a thousand values', () => {
    for (let i = 0; i < 1000; i++) {
      const minor = i * 7919 - 500_000; // deterministic spread across both signs
      const formatted = minorToInputString(minor);
      const reparsed = parseMoneyToMinor(formatted);
      expect(reparsed).toBe(Math.abs(minor));
    }
  });

  it('rejects values beyond safe integer range', () => {
    expect(parseMoney('999999999999999999999.99').ok).toBe(false);
  });
});

describe('formatMoney', () => {
  it('formats with sign and currency', () => {
    expect(formatMoney(-1234)).toBe('-$12.34');
    expect(formatMoney(123456)).toBe('$1,234.56');
    expect(formatMoney(0)).toBe('$0.00');
  });

  it('formats magnitude only when asked', () => {
    expect(formatAbsMoney(-1234)).toBe('$12.34');
  });

  it('honours a non-USD currency', () => {
    expect(formatMoney(1234, { currency: 'EUR', locale: 'en-US' })).toBe('€12.34');
  });
});

describe('helpers', () => {
  it('sums without drift', () => {
    expect(sumMinor([1234, -560, 7, -1])).toBe(680);
    expect(sumMinor([])).toBe(0);
  });

  it('absMinor normalises -0', () => {
    expect(Object.is(absMinor(-0), 0)).toBe(true);
    expect(absMinor(-500)).toBe(500);
  });

  it('ratio guards divide-by-zero', () => {
    expect(ratio(50, 0)).toBe(0);
    expect(ratio(2500, 5000)).toBe(0.5);
  });

  it('amountsWithin uses a percentage with a floor', () => {
    // 15% of $10.00 is $1.50, but the $1.00 floor dominates for small amounts.
    expect(amountsWithin(1000, 1100, 0.15)).toBe(true);
    expect(amountsWithin(1000, 1200, 0.15)).toBe(false);
    // Floor lets tiny amounts still match within a dollar.
    expect(amountsWithin(100, 150, 0.15)).toBe(true);
  });
});
