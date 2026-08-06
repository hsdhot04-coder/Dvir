import { describe, it, expect } from 'vitest';
import { resolvePreset, monthsInRange, formatRange, normalizeCustomRange } from './range';

describe('resolvePreset', () => {
  const today = '2026-03-15';

  it('snaps every preset to whole months', () => {
    // A half-month range makes a savings rate meaningless and compares badly
    // against the month figures elsewhere in the app.
    for (const preset of ['this-month', 'last-month', 'last-3', 'last-6', 'last-12'] as const) {
      const range = resolvePreset(preset, today);
      expect(range.from.slice(8)).toBe('01');
      expect(['28', '29', '30', '31']).toContain(range.to.slice(8));
    }
  });

  it('resolves this month', () => {
    expect(resolvePreset('this-month', today)).toEqual({ from: '2026-03-01', to: '2026-03-31' });
  });

  it('resolves last month', () => {
    expect(resolvePreset('last-month', today)).toEqual({ from: '2026-02-01', to: '2026-02-28' });
  });

  it('includes the current month in the trailing windows', () => {
    expect(resolvePreset('last-3', today)).toEqual({ from: '2026-01-01', to: '2026-03-31' });
    expect(resolvePreset('last-6', today)).toEqual({ from: '2025-10-01', to: '2026-03-31' });
    expect(resolvePreset('last-12', today)).toEqual({ from: '2025-04-01', to: '2026-03-31' });
  });

  it('resolves year to date from January 1st', () => {
    expect(resolvePreset('ytd', today)).toEqual({ from: '2026-01-01', to: '2026-03-31' });
  });

  it('crosses a year boundary correctly', () => {
    expect(resolvePreset('last-month', '2026-01-10')).toEqual({
      from: '2025-12-01',
      to: '2025-12-31',
    });
    expect(resolvePreset('last-3', '2026-01-10')).toEqual({ from: '2025-11-01', to: '2026-01-31' });
  });

  it('handles a leap February', () => {
    expect(resolvePreset('this-month', '2024-02-10').to).toBe('2024-02-29');
    expect(resolvePreset('this-month', '2026-02-10').to).toBe('2026-02-28');
  });
});

describe('monthsInRange', () => {
  it('lists every month a range touches', () => {
    expect(monthsInRange({ from: '2026-01-15', to: '2026-03-02' })).toEqual([
      '2026-01',
      '2026-02',
      '2026-03',
    ]);
  });

  it('returns a single month for a within-month range', () => {
    expect(monthsInRange({ from: '2026-03-02', to: '2026-03-09' })).toEqual(['2026-03']);
  });
});

describe('formatRange', () => {
  it('names a single month', () => {
    expect(formatRange({ from: '2026-03-01', to: '2026-03-31' })).toBe('March 2026');
  });

  it('abbreviates a within-year span', () => {
    expect(formatRange({ from: '2026-01-01', to: '2026-03-31' })).toBe('January – March 2026');
  });

  it('spells out both years across a boundary', () => {
    expect(formatRange({ from: '2025-11-01', to: '2026-01-31' })).toBe(
      'November 2025 – January 2026',
    );
  });
});

describe('normalizeCustomRange', () => {
  it('orders a backwards range rather than returning nothing', () => {
    expect(normalizeCustomRange('2026-03-31', '2026-03-01')).toEqual({
      from: '2026-03-01',
      to: '2026-03-31',
    });
  });

  it('leaves an ordered range alone', () => {
    expect(normalizeCustomRange('2026-03-01', '2026-03-31')).toEqual({
      from: '2026-03-01',
      to: '2026-03-31',
    });
  });
});
