import { describe, it, expect } from 'vitest';
import {
  isIsoDate,
  isMonthKey,
  daysInMonth,
  isLeapYear,
  makeIsoDate,
  todayIso,
  addDays,
  diffDays,
  addMonths,
  diffCalendarMonths,
  dayOfMonth,
  dayOfWeek,
  isLastDayOfMonth,
  startOfMonth,
  endOfMonth,
  monthKeyOf,
  monthStart,
  monthEnd,
  daysInMonthKey,
  addMonthKey,
  diffMonthKeys,
  monthKeyRange,
  lastNMonths,
  formatIsoDate,
  formatMonthKey,
  formatRelativeDay,
  formatDaysUntil,
  clampIsoDate,
} from './dates';

// This suite is run three times in CI under different TZ values
// (UTC, America/New_York, Pacific/Kiritimati) — see `npm run test:tz`.
// Every assertion here must hold in all three, which is the whole point of
// storing civil date strings rather than Date objects.
describe('timezone independence', () => {
  it('reports the current TZ so a failure is diagnosable', () => {
    expect(typeof Intl.DateTimeFormat().resolvedOptions().timeZone).toBe('string');
  });

  it('never shifts a day across add/diff round trips', () => {
    const d = '2026-03-15';
    expect(addDays(d, 0)).toBe('2026-03-15');
    expect(addDays(d, 1)).toBe('2026-03-16');
    expect(addDays(d, -1)).toBe('2026-03-14');
    expect(addDays(addDays(d, 37), -37)).toBe(d);
  });

  it('crosses a US DST spring-forward boundary without losing a day', () => {
    // 2026-03-08 is the US DST transition. A local-midnight Date would make
    // this a 23-hour day and round the wrong way.
    expect(addDays('2026-03-07', 1)).toBe('2026-03-08');
    expect(addDays('2026-03-08', 1)).toBe('2026-03-09');
    expect(diffDays('2026-03-07', '2026-03-09')).toBe(2);
  });

  it('crosses a US DST fall-back boundary without gaining a day', () => {
    expect(addDays('2026-11-01', 1)).toBe('2026-11-02');
    expect(diffDays('2026-10-31', '2026-11-02')).toBe(2);
  });

  it('derives a month key by slicing, not by locale formatting', () => {
    expect(monthKeyOf('2026-01-01')).toBe('2026-01');
    expect(monthKeyOf('2026-12-31')).toBe('2026-12');
  });

  it('formats a date from its parts, so display never drifts either', () => {
    expect(formatIsoDate('2026-01-01', 'long')).toBe('January 1, 2026');
    expect(formatIsoDate('2026-12-31', 'long')).toBe('December 31, 2026');
  });
});

describe('validation', () => {
  it.each(['2026-03-15', '2024-02-29', '2026-01-01', '2026-12-31'])('accepts %s', (d) => {
    expect(isIsoDate(d)).toBe(true);
  });

  it.each(['2026-02-30', '2025-02-29', '2026-13-01', '2026-00-10', '2026-3-15', '03/15/2026', '', null, 42])(
    'rejects %s',
    (d) => {
      expect(isIsoDate(d)).toBe(false);
    },
  );

  it('validates month keys', () => {
    expect(isMonthKey('2026-03')).toBe(true);
    expect(isMonthKey('2026-13')).toBe(false);
    expect(isMonthKey('2026-3')).toBe(false);
  });
});

describe('calendar arithmetic', () => {
  it('knows leap years', () => {
    expect(isLeapYear(2024)).toBe(true);
    expect(isLeapYear(2025)).toBe(false);
    expect(isLeapYear(2000)).toBe(true);
    expect(isLeapYear(1900)).toBe(false);
    expect(daysInMonth(2024, 2)).toBe(29);
    expect(daysInMonth(2025, 2)).toBe(28);
    expect(daysInMonth(2026, 4)).toBe(30);
  });

  it('clamps the day when adding months — the "31st subscription" case', () => {
    // A subscription anchored on the 31st must land on the last day of a short
    // month, not roll into the next one.
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonths('2024-01-31', 1)).toBe('2024-02-29');
    expect(addMonths('2026-03-31', 1)).toBe('2026-04-30');
    expect(addMonths('2026-01-31', 12)).toBe('2027-01-31');
  });

  it('adds months across year boundaries in both directions', () => {
    expect(addMonths('2026-12-15', 1)).toBe('2027-01-15');
    expect(addMonths('2026-01-15', -1)).toBe('2025-12-15');
    expect(addMonths('2026-06-15', -18)).toBe('2024-12-15');
  });

  it('counts calendar months ignoring the day', () => {
    expect(diffCalendarMonths('2026-01-31', '2026-02-01')).toBe(1);
    expect(diffCalendarMonths('2026-01-01', '2027-01-01')).toBe(12);
    expect(diffCalendarMonths('2026-03-15', '2026-01-15')).toBe(-2);
  });

  it('clamps out-of-range parts in makeIsoDate', () => {
    expect(makeIsoDate(2026, 2, 31)).toBe('2026-02-28');
    expect(makeIsoDate(2026, 2, 0)).toBe('2026-02-01');
  });

  it('finds month boundaries', () => {
    expect(startOfMonth('2026-03-15')).toBe('2026-03-01');
    expect(endOfMonth('2026-02-10')).toBe('2026-02-28');
    expect(endOfMonth('2024-02-10')).toBe('2024-02-29');
    expect(isLastDayOfMonth('2026-02-28')).toBe(true);
    expect(isLastDayOfMonth('2026-02-27')).toBe(false);
  });

  it('exposes day components', () => {
    expect(dayOfMonth('2026-03-15')).toBe(15);
    // 2026-03-15 is a Sunday.
    expect(dayOfWeek('2026-03-15')).toBe(0);
  });
});

describe('month keys', () => {
  it('maps to and from date bounds', () => {
    expect(monthStart('2026-03')).toBe('2026-03-01');
    expect(monthEnd('2026-02')).toBe('2026-02-28');
    expect(monthEnd('2024-02')).toBe('2024-02-29');
    expect(daysInMonthKey('2026-04')).toBe(30);
  });

  it('adds and diffs across year boundaries', () => {
    expect(addMonthKey('2026-12', 1)).toBe('2027-01');
    expect(addMonthKey('2026-01', -1)).toBe('2025-12');
    expect(diffMonthKeys('2026-01', '2026-12')).toBe(11);
    expect(diffMonthKeys('2026-12', '2026-01')).toBe(-11);
  });

  it('builds inclusive ranges', () => {
    expect(monthKeyRange('2026-01', '2026-03')).toEqual(['2026-01', '2026-02', '2026-03']);
    expect(monthKeyRange('2026-03', '2026-03')).toEqual(['2026-03']);
    expect(monthKeyRange('2026-03', '2026-01')).toEqual([]);
  });

  it('returns the last N months oldest-first', () => {
    expect(lastNMonths('2026-03', 3)).toEqual(['2026-01', '2026-02', '2026-03']);
    expect(lastNMonths('2026-01', 2)).toEqual(['2025-12', '2026-01']);
    expect(lastNMonths('2026-01', 0)).toEqual([]);
  });
});

describe('display', () => {
  it('formats dates in each style', () => {
    expect(formatIsoDate('2026-03-15', 'short')).toBe('03/15');
    expect(formatIsoDate('2026-03-15', 'medium')).toBe('Mar 15, 2026');
    expect(formatIsoDate('2026-03-15', 'long')).toBe('March 15, 2026');
    expect(formatIsoDate('2026-03-15', 'weekday')).toBe('Sunday, Mar 15');
  });

  it('formats month keys', () => {
    expect(formatMonthKey('2026-03')).toBe('March 2026');
    expect(formatMonthKey('2026-03', 'short')).toBe('Mar 26');
  });

  it('formats relative days for list headers', () => {
    const today = '2026-03-15';
    expect(formatRelativeDay('2026-03-15', today)).toBe('Today');
    expect(formatRelativeDay('2026-03-14', today)).toBe('Yesterday');
    expect(formatRelativeDay('2026-03-11', today)).toBe('Wednesday, Mar 11');
    expect(formatRelativeDay('2026-01-02', today)).toBe('Jan 2');
    expect(formatRelativeDay('2025-11-02', today)).toBe('Nov 2, 2025');
  });

  it('formats days until a renewal', () => {
    const today = '2026-03-15';
    expect(formatDaysUntil('2026-03-15', today)).toBe('today');
    expect(formatDaysUntil('2026-03-16', today)).toBe('tomorrow');
    expect(formatDaysUntil('2026-03-14', today)).toBe('yesterday');
    expect(formatDaysUntil('2026-03-18', today)).toBe('in 3 days');
    expect(formatDaysUntil('2026-03-10', today)).toBe('5 days ago');
    expect(formatDaysUntil('2026-09-15', today)).toBe('in 6 months');
  });

  it('clamps into a range', () => {
    expect(clampIsoDate('2026-03-15', '2026-01-01', '2026-12-31')).toBe('2026-03-15');
    expect(clampIsoDate('2025-01-01', '2026-01-01', '2026-12-31')).toBe('2026-01-01');
    expect(clampIsoDate('2027-01-01', '2026-01-01', '2026-12-31')).toBe('2026-12-31');
  });
});

describe('todayIso', () => {
  it('uses the local calendar day', () => {
    const now = new Date(2026, 2, 15, 23, 30); // local 2026-03-15 23:30
    expect(todayIso(now)).toBe('2026-03-15');
  });

  it('returns a valid IsoDate for the real now', () => {
    expect(isIsoDate(todayIso())).toBe(true);
  });
});
