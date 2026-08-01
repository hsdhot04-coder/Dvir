/**
 * Cadence classification.
 *
 * Day-gap bands alone are not enough for anything monthly. Real monthly billing
 * wobbles between 28 and 31 days, and a subscription anchored on the 31st clamps
 * to the 28th in February — a pure day-gap scorer sees that as irregular and
 * misses a subscription that is obviously monthly to a human. So the
 * monthly-family cadences are re-scored on calendar-month difference plus
 * day-of-month deviation, which is materially more accurate.
 */

import type { Cadence, IsoDate } from '../types';
import { diffCalendarMonths, diffDays, dayOfMonth, isLastDayOfMonth } from '../dates';
import { median } from '@/lib/stats';

export interface CadenceSpec {
  cadence: Cadence;
  targetDays: number;
  minDays: number;
  maxDays: number;
  /** Calendar-month step, for the monthly family. */
  months?: number;
}

export const CADENCES: CadenceSpec[] = [
  { cadence: 'weekly', targetDays: 7, minDays: 6, maxDays: 8 },
  { cadence: 'biweekly', targetDays: 14, minDays: 12, maxDays: 16 },
  { cadence: 'semimonthly', targetDays: 15, minDays: 13, maxDays: 18 },
  { cadence: 'monthly', targetDays: 30.44, minDays: 26, maxDays: 35, months: 1 },
  { cadence: 'bimonthly', targetDays: 61, minDays: 55, maxDays: 67, months: 2 },
  { cadence: 'quarterly', targetDays: 91.3, minDays: 84, maxDays: 98, months: 3 },
  { cadence: 'semiannual', targetDays: 182.6, minDays: 172, maxDays: 194, months: 6 },
  { cadence: 'annual', targetDays: 365.25, minDays: 350, maxDays: 380, months: 12 },
];

export interface CadenceMatch {
  cadence: Cadence;
  /** Fraction of consecutive gaps that fit the cadence. */
  matchRate: number;
  intervalDays: number;
  /** Gaps that were roughly a whole multiple of the cadence — a skipped period. */
  missedPeriods: number;
}

/**
 * Does a pair of dates fit a monthly-family step?
 *
 * End-of-month dates are treated as equivalent, so Jan 31 → Feb 28 counts as a
 * clean monthly step rather than a three-day miss.
 */
function monthlyPairMatches(a: IsoDate, b: IsoDate, months: number, dayTolerance: number): boolean {
  if (diffCalendarMonths(a, b) !== months) return false;
  if (isLastDayOfMonth(a) && isLastDayOfMonth(b)) return true;
  return Math.abs(dayOfMonth(a) - dayOfMonth(b)) <= dayTolerance;
}

/**
 * Score a date series against every cadence and return the best fit.
 *
 * @param dates ascending, deduplicated
 * @param dayTolerance how far the day-of-month may drift for monthly cadences
 */
export function classifyCadence(
  dates: readonly IsoDate[],
  dayTolerance = 3,
): CadenceMatch | null {
  if (dates.length < 2) return null;

  const gaps: number[] = [];
  for (let i = 1; i < dates.length; i++) gaps.push(diffDays(dates[i - 1]!, dates[i]!));
  if (gaps.length === 0) return null;

  let best: CadenceMatch | null = null;

  // A gap that is a whole multiple of the cadence counts as a match, but only a
  // partial one. Full credit would let almost any irregular series clear the
  // threshold, since some multiple of some cadence fits nearly any gap.
  const SKIP_CREDIT = 0.5;

  for (const spec of CADENCES) {
    let hits = 0;
    let missed = 0;

    for (let i = 1; i < dates.length; i++) {
      const from = dates[i - 1]!;
      const to = dates[i]!;
      const gap = diffDays(from, to);

      // Monthly-family cadences use calendar arithmetic; everything else uses
      // day bands, where a week really is seven days.
      if (spec.months !== undefined) {
        if (monthlyPairMatches(from, to, spec.months, dayTolerance)) {
          hits++;
          continue;
        }
        // A skipped period: still the same series, with a gap recorded.
        let skipped = false;
        for (let k = 2; k <= 3; k++) {
          if (monthlyPairMatches(from, to, spec.months * k, dayTolerance)) {
            hits += SKIP_CREDIT;
            missed += k - 1;
            skipped = true;
            break;
          }
        }
        if (skipped) continue;
      } else {
        if (gap >= spec.minDays && gap <= spec.maxDays) {
          hits++;
          continue;
        }
        let skipped = false;
        for (let k = 2; k <= 3; k++) {
          if (gap >= spec.minDays * k && gap <= spec.maxDays * k) {
            hits += SKIP_CREDIT;
            missed += k - 1;
            skipped = true;
            break;
          }
        }
        if (skipped) continue;
      }
    }

    const matchRate = hits / gaps.length;
    if (matchRate === 0) continue;

    const candidate: CadenceMatch = {
      cadence: spec.cadence,
      matchRate,
      intervalDays: Math.round(median(gaps)),
      missedPeriods: missed,
    };

    if (
      !best ||
      candidate.matchRate > best.matchRate ||
      (candidate.matchRate === best.matchRate &&
        Math.abs(candidate.intervalDays - spec.targetDays) <
          Math.abs(best.intervalDays - (CADENCES.find((c) => c.cadence === best!.cadence)?.targetDays ?? 0)))
    ) {
      best = candidate;
    }
  }

  return best;
}

export function cadenceLabel(cadence: Cadence): string {
  switch (cadence) {
    case 'weekly':
      return 'Weekly';
    case 'biweekly':
      return 'Every 2 weeks';
    case 'semimonthly':
      return 'Twice a month';
    case 'monthly':
      return 'Monthly';
    case 'bimonthly':
      return 'Every 2 months';
    case 'quarterly':
      return 'Quarterly';
    case 'semiannual':
      return 'Every 6 months';
    case 'annual':
      return 'Yearly';
    default:
      return cadence;
  }
}

/** Occurrences per year, for the "costs you $X a month" figure. */
export function occurrencesPerYear(cadence: Cadence): number {
  switch (cadence) {
    case 'weekly':
      return 52;
    case 'biweekly':
      return 26;
    case 'semimonthly':
      return 24;
    case 'monthly':
      return 12;
    case 'bimonthly':
      return 6;
    case 'quarterly':
      return 4;
    case 'semiannual':
      return 2;
    case 'annual':
      return 1;
    default:
      return 12;
  }
}
