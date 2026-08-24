import { describe, expect, it } from 'vitest';
import {
  addDays,
  diffDays,
  formatHHmm,
  formatIsoDate,
  formatMillis,
  formatRelativeDay,
  isHHmm,
  isIsoDate,
  makeIsoDate,
  nowHHmm,
  todayIso,
  toParts,
} from './dates';

/*
 * This suite runs under three timezones (see the test:tz script): UTC,
 * America/New_York and Pacific/Kiritimati (UTC+14). Every assertion here must
 * hold in all of them — that is the whole point of civil-date strings.
 */

describe('isIsoDate', () => {
  it('accepts real dates and rejects malformed or impossible ones', () => {
    expect(isIsoDate('2026-08-24')).toBe(true);
    expect(isIsoDate('2024-02-29')).toBe(true); // leap day
    expect(isIsoDate('2026-02-29')).toBe(false);
    expect(isIsoDate('2026-13-01')).toBe(false);
    expect(isIsoDate('2026-00-10')).toBe(false);
    expect(isIsoDate('2026-8-4')).toBe(false);
    expect(isIsoDate('24/08/2026')).toBe(false);
    expect(isIsoDate(20260824)).toBe(false);
  });
});

describe('isHHmm', () => {
  it('accepts 24h wall-clock times and rejects everything else', () => {
    expect(isHHmm('00:00')).toBe(true);
    expect(isHHmm('23:59')).toBe(true);
    expect(isHHmm('07:20')).toBe(true);
    expect(isHHmm('24:00')).toBe(false);
    expect(isHHmm('7:20')).toBe(false);
    expect(isHHmm('12:60')).toBe(false);
    expect(isHHmm('')).toBe(false);
  });
});

describe('todayIso / nowHHmm', () => {
  it('reads the local calendar of the passed clock', () => {
    // 2026-03-15 12:00 local, constructed with local-time parts.
    const noon = new Date(2026, 2, 15, 12, 0);
    expect(todayIso(noon)).toBe('2026-03-15');
    expect(nowHHmm(noon)).toBe('12:00');
  });

  it('pads single digits', () => {
    const early = new Date(2026, 0, 5, 7, 3);
    expect(todayIso(early)).toBe('2026-01-05');
    expect(nowHHmm(early)).toBe('07:03');
  });
});

describe('day arithmetic', () => {
  it('adds and diffs days across month and year boundaries', () => {
    expect(addDays('2026-08-24', 1)).toBe('2026-08-25');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(diffDays('2026-08-24', '2026-08-25')).toBe(1);
    expect(diffDays('2026-08-25', '2026-08-24')).toBe(-1);
    expect(diffDays('2026-01-01', '2027-01-01')).toBe(365);
  });

  it('clamps in makeIsoDate', () => {
    expect(makeIsoDate(2026, 2, 31)).toBe('2026-02-28');
    expect(makeIsoDate(2026, 14, 5)).toBe('2026-12-05');
  });

  it('parses parts back out', () => {
    expect(toParts('2026-08-24')).toEqual({ year: 2026, month: 8, day: 24 });
    expect(() => toParts('junk')).toThrow();
  });
});

describe('display formatting', () => {
  it('formats civil dates without touching a locale', () => {
    expect(formatIsoDate('2026-08-24')).toBe('Aug 24, 2026');
    expect(formatIsoDate('2026-08-24', 'long')).toBe('August 24, 2026');
    expect(formatIsoDate('2026-08-24', 'short')).toBe('08/24');
    expect(formatIsoDate('2026-08-24', 'weekday')).toBe('Monday, Aug 24');
  });

  it('renders relative day names against a fixed today', () => {
    const today = '2026-08-24';
    expect(formatRelativeDay('2026-08-24', today)).toBe('Today');
    expect(formatRelativeDay('2026-08-23', today)).toBe('Yesterday');
    expect(formatRelativeDay('2026-08-25', today)).toBe('Tomorrow');
    expect(formatRelativeDay('2026-08-20', today)).toBe('Thursday, Aug 20');
    expect(formatRelativeDay('2026-01-05', today)).toBe('Jan 5');
    expect(formatRelativeDay('2025-12-31', today)).toBe('Dec 31, 2025');
  });

  it('formats HH:mm for humans', () => {
    expect(formatHHmm('07:20')).toBe('7:20 AM');
    expect(formatHHmm('12:00')).toBe('12:00 PM');
    expect(formatHHmm('00:05')).toBe('12:05 AM');
    expect(formatHHmm('16:45')).toBe('4:45 PM');
    expect(formatHHmm('nonsense')).toBe('nonsense');
  });

  it('stamps signature millis in local wall-clock terms', () => {
    // Construct from local parts so the expectation holds in every TZ the
    // suite runs under.
    const at = new Date(2026, 7, 24, 14, 41).getTime();
    expect(formatMillis(at)).toBe('Aug 24, 2026, 2:41 PM');
    const midnight = new Date(2026, 7, 24, 0, 7).getTime();
    expect(formatMillis(midnight)).toBe('Aug 24, 2026, 12:07 AM');
  });
});
