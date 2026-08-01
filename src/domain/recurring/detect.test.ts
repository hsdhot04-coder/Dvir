import { describe, it, expect, beforeEach } from 'vitest';
import { detectRecurring, mergeWithExisting, monthlyEquivalent, detectPriceChanges } from './detect';
import { classifyCadence, cadenceLabel, occurrencesPerYear } from './cadence';
import { makeTransaction, resetFactories, CAT } from '@/test/factories';
import { addMonths, addDays } from '@/domain/dates';
import type { RecurringSeries, Transaction } from '@/domain/types';

const TODAY = '2026-04-01';
const opts = { today: TODAY };

beforeEach(resetFactories);

/** Build a series of transactions at a fixed monthly anchor. */
function monthly(
  description: string,
  amountMinor: number,
  count: number,
  day: number,
  startMonth = '2025-05',
): Transaction[] {
  const out: Transaction[] = [];
  for (let i = 0; i < count; i++) {
    const base = `${startMonth}-01`;
    const shifted = addMonths(base, i);
    const [y, m] = shifted.split('-');
    const daysIn = new Date(Number(y), Number(m), 0).getDate();
    out.push(
      makeTransaction({
        postedDate: `${y}-${m}-${String(Math.min(day, daysIn)).padStart(2, '0')}`,
        amountMinor,
        descriptionRaw: description,
      }),
    );
  }
  return out;
}

function everyNDays(description: string, amountMinor: number, count: number, n: number, start: string): Transaction[] {
  return Array.from({ length: count }, (_, i) =>
    makeTransaction({ postedDate: addDays(start, i * n), amountMinor, descriptionRaw: description }),
  );
}

describe('classifyCadence', () => {
  it('detects a clean monthly series', () => {
    const dates = ['2026-01-12', '2026-02-12', '2026-03-12', '2026-04-12'];
    const match = classifyCadence(dates);
    expect(match?.cadence).toBe('monthly');
    expect(match?.matchRate).toBe(1);
  });

  it('uses calendar arithmetic so month-length wobble is not irregularity', () => {
    // 28, 31, 30 day gaps are all "monthly" to a human, and a pure day-gap
    // scorer struggles to say so.
    const dates = ['2026-01-15', '2026-02-15', '2026-03-15', '2026-04-15'];
    expect(classifyCadence(dates)?.matchRate).toBe(1);
  });

  it('handles a 31st subscription clamping into February', () => {
    // The case a naive day-gap detector misses entirely: Jan 31 -> Feb 28 is a
    // 28-day gap, Feb 28 -> Mar 31 is 31.
    const dates = ['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30'];
    const match = classifyCadence(dates);
    expect(match?.cadence).toBe('monthly');
    expect(match?.matchRate).toBe(1);
  });

  it('detects weekly, biweekly, quarterly and annual', () => {
    expect(classifyCadence(['2026-01-05', '2026-01-12', '2026-01-19', '2026-01-26'])?.cadence).toBe('weekly');
    expect(classifyCadence(['2026-01-05', '2026-01-19', '2026-02-02', '2026-02-16'])?.cadence).toBe('biweekly');
    expect(classifyCadence(['2025-01-15', '2025-04-15', '2025-07-15', '2025-10-15'])?.cadence).toBe('quarterly');
    expect(classifyCadence(['2023-06-14', '2024-06-14', '2025-06-14', '2026-06-14'])?.cadence).toBe('annual');
  });

  it('counts a skipped period without breaking the series', () => {
    // One refunded or paused month does not stop something being a subscription,
    // but the skip earns partial credit rather than full — otherwise almost any
    // irregular series clears the threshold via some multiple of some cadence.
    const dates = ['2026-01-12', '2026-02-12', '2026-04-12', '2026-05-12'];
    const match = classifyCadence(dates);
    expect(match?.cadence).toBe('monthly');
    expect(match?.missedPeriods).toBe(1);
    expect(match!.matchRate).toBeGreaterThanOrEqual(0.6);
    expect(match!.matchRate).toBeLessThan(1);
  });

  it('returns null for too few dates', () => {
    expect(classifyCadence(['2026-01-01'])).toBeNull();
    expect(classifyCadence([])).toBeNull();
  });

  it('scores random dates poorly', () => {
    const match = classifyCadence(['2026-01-03', '2026-01-19', '2026-03-02', '2026-03-05']);
    expect(match === null || match.matchRate < 0.6).toBe(true);
  });

  it('labels and annualises cadences', () => {
    expect(cadenceLabel('biweekly')).toBe('Every 2 weeks');
    expect(occurrencesPerYear('monthly')).toBe(12);
    expect(occurrencesPerYear('annual')).toBe(1);
  });
});

describe('detectRecurring', () => {
  it('finds a clean monthly subscription', () => {
    const series = detectRecurring(monthly('NETFLIX.COM', -1549, 10, 12), opts);
    expect(series).toHaveLength(1);
    expect(series[0]!.merchantKey).toBe('NETFLIX');
    expect(series[0]!.cadence).toBe('monthly');
    expect(series[0]!.typicalAmountMinor).toBe(-1549);
    expect(series[0]!.isSubscription).toBe(true);
    expect(series[0]!.confidence).toBeGreaterThan(0.8);
  });

  it('predicts the next date, clamped into a short month', () => {
    // A 31st anchor must land on Feb 28, not roll into March.
    const txns = [
      makeTransaction({ postedDate: '2025-10-31', amountMinor: -299, descriptionRaw: 'APPLE.COM/BILL' }),
      makeTransaction({ postedDate: '2025-11-30', amountMinor: -299, descriptionRaw: 'APPLE.COM/BILL' }),
      makeTransaction({ postedDate: '2025-12-31', amountMinor: -299, descriptionRaw: 'APPLE.COM/BILL' }),
      makeTransaction({ postedDate: '2026-01-31', amountMinor: -299, descriptionRaw: 'APPLE.COM/BILL' }),
    ];
    const series = detectRecurring(txns, { today: '2026-02-05' });
    expect(series[0]!.nextExpectedDate).toBe('2026-02-28');
  });

  it('requires a minimum number of occurrences', () => {
    expect(detectRecurring(monthly('NETFLIX', -1549, 2, 12), opts)).toHaveLength(0);
    expect(detectRecurring(monthly('NETFLIX', -1549, 3, 12), opts)).toHaveLength(1);
  });

  it('detects biweekly payroll as recurring but not as a subscription', () => {
    const txns = everyNDays('NAVY FEDERAL CU DIRECT DEP', 250000, 12, 14, '2025-10-03');
    const series = detectRecurring(txns, opts);
    expect(series).toHaveLength(1);
    expect(series[0]!.cadence).toBe('biweekly');
    // Income is not a subscription.
    expect(series[0]!.isSubscription).toBe(false);
  });

  it('flags a variable utility bill without calling it a subscription', () => {
    const txns = [
      makeTransaction({ postedDate: '2025-11-15', amountMinor: -8200, descriptionRaw: 'CITY UTILITIES' }),
      makeTransaction({ postedDate: '2025-12-16', amountMinor: -13400, descriptionRaw: 'CITY UTILITIES' }),
      makeTransaction({ postedDate: '2026-01-15', amountMinor: -14900, descriptionRaw: 'CITY UTILITIES' }),
      makeTransaction({ postedDate: '2026-02-16', amountMinor: -9100, descriptionRaw: 'CITY UTILITIES' }),
      makeTransaction({ postedDate: '2026-03-15', amountMinor: -7600, descriptionRaw: 'CITY UTILITIES' }),
    ];
    const series = detectRecurring(txns, opts);
    expect(series).toHaveLength(1);
    expect(series[0]!.variableAmount).toBe(true);
    expect(series[0]!.isSubscription).toBe(false);
  });

  it('excludes rent from subscriptions even though it recurs', () => {
    const series = detectRecurring(monthly('PROPERTY MGMT RENT', -185000, 8, 1), opts);
    expect(series[0]!.isSubscription).toBe(false);
  });

  it('survives one skipped month', () => {
    const txns = monthly('SPOTIFY USA', -1199, 10, 3).filter((_, i) => i !== 5);
    const series = detectRecurring(txns, opts);
    expect(series).toHaveLength(1);
    expect(series[0]!.missedPeriods).toBeGreaterThanOrEqual(1);
    expect(series[0]!.cadence).toBe('monthly');
  });

  it('is not fooled by one-off purchases at a subscription merchant', () => {
    // A $9.99 monthly plan plus scattered large purchases at the same merchant.
    const subscription = monthly('AMAZON', -999, 10, 7);
    const oneOffs = [
      makeTransaction({ postedDate: '2025-08-03', amountMinor: -4732, descriptionRaw: 'AMAZON' }),
      makeTransaction({ postedDate: '2025-11-19', amountMinor: -12980, descriptionRaw: 'AMAZON' }),
      makeTransaction({ postedDate: '2026-02-27', amountMinor: -8150, descriptionRaw: 'AMAZON' }),
    ];
    const series = detectRecurring([...subscription, ...oneOffs], opts);
    const plan = series.find((s) => Math.abs(s.typicalAmountMinor) === 999);
    expect(plan).toBeDefined();
    expect(plan!.occurrenceCount).toBe(10);
  });

  it('merges near-identical merchant names', () => {
    const a = monthly('NETFLIX.COM', -1549, 5, 12, '2025-06');
    const b = monthly('NETFLIX', -1549, 5, 12, '2025-11');
    const series = detectRecurring([...a, ...b], opts);
    expect(series).toHaveLength(1);
    expect(series[0]!.occurrenceCount).toBe(10);
  });

  it('ignores transfers', () => {
    const txns = monthly('ONLINE PAYMENT THANK YOU', -50000, 8, 22).map((t) => ({
      ...t,
      categoryId: CAT.transfer,
    }));
    expect(detectRecurring(txns, opts)).toHaveLength(0);
  });

  it('ignores deleted and excluded rows', () => {
    const txns = monthly('NETFLIX', -1549, 8, 12).map((t, i) =>
      i < 6 ? { ...t, deletedAt: 1 } : t,
    );
    expect(detectRecurring(txns, opts)).toHaveLength(0);
  });

  it('marks a stopped series as ended and predicts no next date', () => {
    const txns = monthly('OLD GYM', -2499, 6, 8, '2024-01');
    const series = detectRecurring(txns, { today: TODAY, lookbackMonths: 36 });
    expect(series[0]!.status).toBe('ended');
    expect(series[0]!.nextExpectedDate).toBeUndefined();
  });

  it('gives higher confidence to a more regular series', () => {
    const regular = detectRecurring(monthly('REGULAR SHOP', -1000, 10, 12), opts);
    const irregular = detectRecurring(
      [
        makeTransaction({ postedDate: '2026-01-03', amountMinor: -1000, descriptionRaw: 'IRREGULAR SHOP' }),
        makeTransaction({ postedDate: '2026-01-31', amountMinor: -1000, descriptionRaw: 'IRREGULAR SHOP' }),
        makeTransaction({ postedDate: '2026-03-06', amountMinor: -1000, descriptionRaw: 'IRREGULAR SHOP' }),
      ],
      opts,
    );
    expect(regular[0]!.confidence).toBeGreaterThan(irregular[0]?.confidence ?? 0);
  });

  it('never reports certainty', () => {
    const series = detectRecurring(monthly('NETFLIX', -1549, 12, 12), opts);
    expect(series[0]!.confidence).toBeLessThanOrEqual(1);
    expect(series[0]!.userState).toBe('unreviewed');
  });
});

describe('price changes', () => {
  it('reports a rise that sticks', () => {
    const members = [
      { date: '2025-10-12', amount: -1549 },
      { date: '2025-11-12', amount: -1549 },
      { date: '2025-12-12', amount: -1799 },
      { date: '2026-01-12', amount: -1799 },
      { date: '2026-02-12', amount: -1799 },
    ].map((m) => ({ txn: makeTransaction({}), date: m.date, amount: m.amount }));

    const changes = detectPriceChanges(members);
    expect(changes).toHaveLength(1);
    expect(changes![0]).toMatchObject({ at: '2025-12-12', fromMinor: -1549, toMinor: -1799 });
  });

  it('ignores a one-off blip', () => {
    const members = [
      { date: '2025-10-12', amount: -1549 },
      { date: '2025-11-12', amount: -1549 },
      { date: '2025-12-12', amount: -2999 },
      { date: '2026-01-12', amount: -1549 },
      { date: '2026-02-12', amount: -1549 },
    ].map((m) => ({ txn: makeTransaction({}), date: m.date, amount: m.amount }));

    expect(detectPriceChanges(members)).toBeUndefined();
  });

  it('surfaces the change on a detected series', () => {
    const txns = [
      ...monthly('NETFLIX', -1549, 5, 12, '2025-06'),
      ...monthly('NETFLIX', -1799, 5, 12, '2025-11'),
    ];
    const series = detectRecurring(txns, opts);
    expect(series[0]!.priceChanges?.[0]?.toMinor).toBe(-1799);
  });
});

describe('mergeWithExisting', () => {
  const fresh = (over: Partial<RecurringSeries> = {}): RecurringSeries =>
    ({
      id: 'new-1',
      merchantKey: 'NETFLIX',
      displayName: 'Netflix',
      cadence: 'monthly',
      intervalDays: 30,
      typicalAmountMinor: -1549,
      amountMinMinor: -1549,
      amountMaxMinor: -1549,
      variableAmount: false,
      firstSeen: '2025-06-12',
      lastSeen: '2026-03-12',
      occurrenceCount: 10,
      missedPeriods: 0,
      confidence: 0.9,
      status: 'active',
      userState: 'unreviewed',
      isSubscription: true,
      memberTxnIds: [],
      detectedAt: 1,
      updatedAt: 1,
      ...over,
    }) as RecurringSeries;

  it('keeps a rejected series rejected across a re-scan', () => {
    // Without this, every import would resurrect everything already dismissed.
    const existing = [fresh({ id: 'old-1', userState: 'rejected' })];
    const { upserts } = mergeWithExisting([fresh()], existing);
    expect(upserts[0]!.id).toBe('old-1');
    expect(upserts[0]!.userState).toBe('rejected');
  });

  it('preserves a user-chosen name and category', () => {
    const existing = [
      fresh({ id: 'old-1', displayName: 'My Netflix', categoryId: 'cat-x', userState: 'confirmed' }),
    ];
    const { upserts } = mergeWithExisting([fresh({ displayName: 'Netflix' })], existing);
    expect(upserts[0]!.displayName).toBe('My Netflix');
    expect(upserts[0]!.categoryId).toBe('cat-x');
  });

  it('updates the detected facts while keeping the identity', () => {
    const existing = [fresh({ id: 'old-1', occurrenceCount: 5, lastSeen: '2026-01-12' })];
    const { upserts } = mergeWithExisting([fresh({ occurrenceCount: 10, lastSeen: '2026-03-12' })], existing);
    expect(upserts[0]!.id).toBe('old-1');
    expect(upserts[0]!.occurrenceCount).toBe(10);
    expect(upserts[0]!.lastSeen).toBe('2026-03-12');
  });

  it('keeps two plans at one merchant apart', () => {
    const existing = [fresh({ id: 'basic', typicalAmountMinor: -999 })];
    const { upserts } = mergeWithExisting([fresh({ typicalAmountMinor: -1999 })], existing);
    expect(upserts[0]!.id).not.toBe('basic');
  });

  it('drops an unreviewed series that no longer detects, but keeps a confirmed one', () => {
    const existing = [
      fresh({ id: 'gone-unreviewed', merchantKey: 'GONE', userState: 'unreviewed' }),
      fresh({ id: 'kept-confirmed', merchantKey: 'KEPT', userState: 'confirmed' }),
    ];
    const { removedIds } = mergeWithExisting([], existing);
    expect(removedIds).toEqual(['gone-unreviewed']);
  });
});

describe('monthlyEquivalent', () => {
  it('annualises then divides, so mixed cadences compare fairly', () => {
    const series = [
      { typicalAmountMinor: -1549, cadence: 'monthly' },
      { typicalAmountMinor: -13900, cadence: 'annual' },
    ] as RecurringSeries[];
    // 15.49 + 139.00/12 = 15.49 + 11.58 = 27.07
    expect(monthlyEquivalent(series)).toBe(2707);
  });

  it('is zero for an empty set', () => {
    expect(monthlyEquivalent([])).toBe(0);
  });
});
