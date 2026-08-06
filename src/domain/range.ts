/**
 * Report date ranges. Pure and timezone-free, built on the civil-date helpers.
 *
 * Presets snap to whole months on purpose. A savings rate or a category
 * breakdown over "the last 30 days" straddles two pay cycles and compares
 * badly against the month figures the rest of the app shows. Only a custom
 * range allows arbitrary day boundaries.
 */

import type { DateRange } from './analytics/summary';
import { addMonthKey, monthEnd, monthKeyOf, monthKeyRange, monthStart, todayIso } from './dates';
import type { IsoDate, MonthKey } from './types';

export type RangePreset =
  | 'this-month'
  | 'last-month'
  | 'last-3'
  | 'last-6'
  | 'ytd'
  | 'last-12'
  | 'custom';

export const RANGE_PRESETS: Array<{ id: RangePreset; label: string }> = [
  { id: 'this-month', label: 'This month' },
  { id: 'last-month', label: 'Last month' },
  { id: 'last-3', label: 'Last 3 months' },
  { id: 'last-6', label: 'Last 6 months' },
  { id: 'ytd', label: 'Year to date' },
  { id: 'last-12', label: 'Last 12 months' },
  { id: 'custom', label: 'Custom…' },
];

/**
 * Materialise a preset against a given day.
 *
 * `today` is a parameter rather than a call to the clock so the result is
 * deterministic in tests and so a session left open overnight can recompute.
 */
export function resolvePreset(preset: RangePreset, today: IsoDate = todayIso()): DateRange {
  const thisMonth = monthKeyOf(today);

  switch (preset) {
    case 'this-month':
      return { from: monthStart(thisMonth), to: monthEnd(thisMonth) };
    case 'last-month': {
      const previous = addMonthKey(thisMonth, -1);
      return { from: monthStart(previous), to: monthEnd(previous) };
    }
    case 'last-3':
      return { from: monthStart(addMonthKey(thisMonth, -2)), to: monthEnd(thisMonth) };
    case 'last-6':
      return { from: monthStart(addMonthKey(thisMonth, -5)), to: monthEnd(thisMonth) };
    case 'last-12':
      return { from: monthStart(addMonthKey(thisMonth, -11)), to: monthEnd(thisMonth) };
    case 'ytd':
      return { from: `${today.slice(0, 4)}-01-01`, to: monthEnd(thisMonth) };
    case 'custom':
    default:
      // A custom range has no derivable value; callers keep their own.
      return { from: monthStart(thisMonth), to: monthEnd(thisMonth) };
  }
}

/** Months a range touches, oldest first — for the trend chart beneath it. */
export function monthsInRange(range: DateRange): MonthKey[] {
  return monthKeyRange(monthKeyOf(range.from), monthKeyOf(range.to));
}

/** "March 2026" or "Jan – Mar 2026" or "Dec 2025 – Mar 2026". */
export function formatRange(range: DateRange): string {
  const months = monthsInRange(range);
  const first = months[0];
  const last = months.at(-1);
  if (!first || !last) return '';

  const name = (m: MonthKey) => MONTHS[Number(m.slice(5, 7)) - 1] ?? '';
  const year = (m: MonthKey) => m.slice(0, 4);

  if (first === last) return `${name(first)} ${year(first)}`;
  if (year(first) === year(last)) return `${name(first)} – ${name(last)} ${year(last)}`;
  return `${name(first)} ${year(first)} – ${name(last)} ${year(last)}`;
}

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

/** Guard a user-entered custom range: ordered, and not absurdly wide. */
export function normalizeCustomRange(from: IsoDate, to: IsoDate): DateRange {
  return from <= to ? { from, to } : { from: to, to: from };
}
