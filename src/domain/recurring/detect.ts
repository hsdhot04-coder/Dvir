/**
 * Recurring charge and subscription detection.
 *
 * Pure: `detectRecurring(transactions, options) => RecurringSeries[]`. No DB, no
 * React. That keeps the whole thing testable against synthetic series, and means
 * moving it into a Web Worker later is a one-line change rather than a rewrite.
 *
 * Pipeline:
 *   1. Group by merchant key, then conservatively merge near-identical groups.
 *   2. Cluster by amount within a group — a merchant can have both a $9.99
 *      subscription and $47 of one-off purchases.
 *   3. Classify the cadence (see cadence.ts for the calendar-aware part).
 *   4. Score confidence, work out the next expected date, detect price changes.
 *
 * Nothing here is presented to the user as fact. Detection is a heuristic: it
 * will miss irregular subscriptions and occasionally invent one from a
 * coincidence, so every result carries a confidence and the UI always offers
 * confirm/reject.
 */

import type {
  Cadence,
  IsoDate,
  Minor,
  PriceChange,
  RecurringSeries,
  RecurringSettings,
  Transaction,
  Uuid,
} from '../types';
import { TRANSFER_ID } from '../types';
import {
  addDays,
  addMonths,
  dayOfMonth,
  dayOfWeek,
  diffDays,
  makeIsoDate,
  toParts,
  daysInMonth,
} from '../dates';
import { classifyCadence, occurrencesPerYear } from './cadence';
import { tokenSimilarity } from '../dedup/key';
import { clamp, cv, median, mode } from '@/lib/stats';
import { newId, now } from '@/lib/id';

export interface DetectOptions extends Partial<RecurringSettings> {
  /** Today, for recency and next-date maths. Injected so tests are deterministic. */
  today: IsoDate;
  /** Categories whose kind is 'transfer' — excluded from detection. */
  transferCategoryIds?: Set<Uuid>;
}

const DEFAULTS: RecurringSettings = {
  minOccurrences: 3,
  amountTolerancePct: 0.15,
  dateToleranceDays: 3,
  lookbackMonths: 18,
};

/** Merchants that are recurring bills rather than cancellable subscriptions. */
const NON_SUBSCRIPTION_HINTS = [
  'RENT', 'MORTGAGE', 'PROPERTY', 'LANDLORD', 'PAYROLL', 'DIRECT DEP', 'IRS', 'TAX',
  'UTILITIES', 'ELECTRIC', 'WATER', 'GAS COMPANY', 'STUDENT LOAN', 'CAR PAYMENT',
  'AUTO LOAN', 'INSURANCE', 'CHILD SUPPORT', 'TUITION',
];

/** Above this, a recurring charge reads as a bill rather than a subscription. */
const SUBSCRIPTION_MAX_MINOR = 20_000;

interface Member {
  txn: Transaction;
  date: IsoDate;
  amount: Minor;
}

export function detectRecurring(
  transactions: readonly Transaction[],
  options: DetectOptions,
): RecurringSeries[] {
  const opts = { ...DEFAULTS, ...options };
  const cutoff = addMonths(opts.today, -opts.lookbackMonths);

  const eligible = transactions.filter(
    (t) =>
      !t.deletedAt &&
      !t.excluded &&
      t.merchantKey !== '' &&
      t.postedDate >= cutoff &&
      t.categoryId !== TRANSFER_ID &&
      !(opts.transferCategoryIds?.has(t.categoryId) ?? false),
  );

  const groups = mergeGroups(groupByMerchant(eligible), opts.amountTolerancePct);
  const out: RecurringSeries[] = [];

  for (const group of groups) {
    if (group.members.length < opts.minOccurrences) continue;

    /*
     * Try the group whole before splitting it by amount.
     *
     * Amount clustering exists to separate a $9.99 subscription from $47 of
     * one-off purchases at the same merchant. But applied first it also shreds a
     * genuinely variable recurring bill — a utility swinging $76 to $149 gets cut
     * into fragments, and the very variability that identifies it as a utility is
     * lost. So: if the whole group already reads as a clean cadence, keep it
     * together; only fall back to clustering when it does not.
     */
    const whole = buildSeries(group.merchantKey, group.members, opts);
    if (whole) {
      out.push(whole);
      continue;
    }

    for (const cluster of clusterByAmount(group.members, opts.amountTolerancePct)) {
      if (cluster.length < opts.minOccurrences) continue;
      const series = buildSeries(group.merchantKey, cluster, opts);
      if (series) out.push(series);
    }
  }

  return out.sort((a, b) => b.confidence - a.confidence);
}

// ------------------------------------------------------------- grouping ---

interface Group {
  merchantKey: string;
  members: Member[];
}

function groupByMerchant(transactions: readonly Transaction[]): Group[] {
  const map = new Map<string, Member[]>();
  for (const t of transactions) {
    const member: Member = { txn: t, date: t.postedDate, amount: t.amountMinor };
    const bucket = map.get(t.merchantKey);
    if (bucket) bucket.push(member);
    else map.set(t.merchantKey, [member]);
  }
  return [...map.entries()].map(([merchantKey, members]) => ({
    merchantKey,
    members: members.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)),
  }));
}

/**
 * Merge groups whose keys are near-identical AND whose typical amounts agree
 * ("NETFLIX COM" alongside "NETFLIX").
 *
 * Deliberately conservative on both axes. A false merge produces a garbage
 * series that misreports a real subscription; a false split just produces two
 * series the user can see and reconcile.
 */
function mergeGroups(groups: Group[], amountTolerancePct: number): Group[] {
  const merged: Group[] = [];

  for (const group of groups) {
    const groupMedian = median(group.members.map((m) => m.amount));
    let absorbed = false;

    for (const target of merged) {
      if (tokenSimilarity(group.merchantKey, target.merchantKey) < 0.7) continue;
      const targetMedian = median(target.members.map((m) => m.amount));
      const tolerance = Math.max(100, Math.abs(targetMedian) * amountTolerancePct);
      if (Math.abs(groupMedian - targetMedian) > tolerance) continue;

      target.members.push(...group.members);
      target.members.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
      // Keep the shorter key as the canonical one — it is usually the cleaner name.
      if (group.merchantKey.length < target.merchantKey.length) {
        target.merchantKey = group.merchantKey;
      }
      absorbed = true;
      break;
    }

    if (!absorbed) merged.push({ ...group, members: [...group.members] });
  }

  return merged;
}

/**
 * Single-link cluster the members by amount.
 *
 * A coffee shop you visit weekly and also cater from once has two very different
 * amounts; only the tight cluster is a recurring charge.
 */
function clusterByAmount(members: Member[], tolerancePct: number): Member[][] {
  const sorted = [...members].sort((a, b) => a.amount - b.amount);
  const clusters: Member[][] = [];
  let current: Member[] = [];

  for (const member of sorted) {
    if (current.length === 0) {
      current = [member];
      continue;
    }
    const previous = current[current.length - 1]!;
    const tolerance = Math.max(100, Math.abs(previous.amount) * tolerancePct);
    if (Math.abs(member.amount - previous.amount) <= tolerance) current.push(member);
    else {
      clusters.push(current);
      current = [member];
    }
  }
  if (current.length > 0) clusters.push(current);

  return clusters.map((c) => c.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)));
}

// --------------------------------------------------------- series build ---

function buildSeries(
  merchantKey: string,
  members: Member[],
  opts: RecurringSettings & DetectOptions,
): RecurringSeries | null {
  // Two charges on the same day are one occurrence for cadence purposes.
  const dates = [...new Set(members.map((m) => m.date))].sort();
  if (dates.length < opts.minOccurrences) return null;

  const match = classifyCadence(dates, opts.dateToleranceDays);
  if (!match || match.matchRate < 0.6) return null;

  const amounts = members.map((m) => m.amount);
  const typical = Math.round(median(amounts));
  const amountCv = cv(amounts);
  const variableAmount = amountCv > 0.15;

  const firstSeen = dates[0]!;
  const lastSeen = dates[dates.length - 1]!;
  const nextExpectedDate = computeNextDate(dates, match.cadence, match.intervalDays);

  const daysSinceLast = diffDays(lastSeen, opts.today);
  const interval = Math.max(1, match.intervalDays);
  const status: RecurringSeries['status'] =
    daysSinceLast <= interval * 1.5 ? 'active' : daysSinceLast <= interval * 3 ? 'lapsed' : 'ended';

  const confidence = scoreConfidence({
    occurrences: dates.length,
    dates,
    amounts,
    matchRate: match.matchRate,
    daysSinceLast,
    intervalDays: interval,
  });

  const timestamp = now();
  const isOutflow = typical < 0;

  return {
    id: newId(),
    merchantKey,
    displayName: members[0]!.txn.merchantName ?? merchantKey,
    accountId: allSame(members.map((m) => m.txn.accountId)),
    categoryId: mode(members.map((m) => m.txn.categoryId)),
    cadence: match.cadence,
    intervalDays: match.intervalDays,
    anchorDayOfMonth: isMonthlyFamily(match.cadence) ? anchorDay(dates) : undefined,
    anchorDayOfWeek: isMonthlyFamily(match.cadence) ? undefined : mode(dates.map(dayOfWeek)),
    typicalAmountMinor: typical,
    amountMinMinor: Math.min(...amounts),
    amountMaxMinor: Math.max(...amounts),
    variableAmount,
    firstSeen,
    lastSeen,
    occurrenceCount: dates.length,
    missedPeriods: match.missedPeriods,
    nextExpectedDate: status === 'ended' ? undefined : nextExpectedDate,
    confidence,
    status,
    userState: 'unreviewed',
    isSubscription:
      isOutflow &&
      !variableAmount &&
      Math.abs(typical) <= SUBSCRIPTION_MAX_MINOR &&
      ['weekly', 'monthly', 'quarterly', 'annual', 'semiannual'].includes(match.cadence) &&
      !NON_SUBSCRIPTION_HINTS.some((hint) => merchantKey.includes(hint)),
    priceChanges: detectPriceChanges(members),
    memberTxnIds: members.map((m) => m.txn.id),
    detectedAt: timestamp,
    updatedAt: timestamp,
  };
}

function isMonthlyFamily(cadence: Cadence): boolean {
  return ['monthly', 'bimonthly', 'quarterly', 'semiannual', 'annual', 'semimonthly'].includes(cadence);
}

function allSame(values: string[]): string | undefined {
  const first = values[0];
  return values.every((v) => v === first) ? first : undefined;
}

/**
 * The typical day of the month, preferring end-of-month when the series clearly
 * bills on the last day.
 */
function anchorDay(dates: readonly IsoDate[]): number {
  const endOfMonthCount = dates.filter((d) => {
    const { year, month, day } = toParts(d);
    return day === daysInMonth(year, month);
  }).length;
  // A "31st" subscription shows up as 28/29/30/31 depending on the month, so a
  // simple mode would pick an arbitrary one.
  if (endOfMonthCount >= dates.length * 0.5) return 31;
  return mode(dates.map(dayOfMonth)) ?? dayOfMonth(dates[dates.length - 1]!);
}

function computeNextDate(dates: readonly IsoDate[], cadence: Cadence, intervalDays: number): IsoDate {
  const last = dates[dates.length - 1]!;

  if (!isMonthlyFamily(cadence)) return addDays(last, intervalDays);

  const monthStep =
    cadence === 'annual' ? 12
    : cadence === 'semiannual' ? 6
    : cadence === 'quarterly' ? 3
    : cadence === 'bimonthly' ? 2
    : 1;

  if (cadence === 'semimonthly') return addDays(last, 15);

  const anchor = anchorDay(dates);
  const next = addMonths(last, monthStep);
  const { year, month } = toParts(next);
  // Clamp into the target month: a 31st anchor lands on Feb 28.
  return makeIsoDate(year, month, Math.min(anchor, daysInMonth(year, month)));
}

interface ConfidenceInput {
  occurrences: number;
  dates: readonly IsoDate[];
  amounts: readonly number[];
  matchRate: number;
  daysSinceLast: number;
  intervalDays: number;
}

/**
 * Blend the signals into 0..1.
 *
 * Weighted toward how many times it has happened and how regular the spacing is,
 * because those are what actually distinguish a subscription from a coincidence.
 */
export function scoreConfidence(input: ConfidenceInput): number {
  const gaps: number[] = [];
  for (let i = 1; i < input.dates.length; i++) {
    gaps.push(diffDays(input.dates[i - 1]!, input.dates[i]!));
  }

  const occScore = clamp((input.occurrences - 2) / 4, 0, 1);
  const regScore = 1 - clamp(cv(gaps) / 0.35, 0, 1);
  const amtScore = 1 - clamp(cv(input.amounts) / 0.25, 0, 1);
  const recScore =
    input.daysSinceLast <= input.intervalDays * 1.25
      ? 1
      : input.daysSinceLast <= input.intervalDays * 2
        ? 0.5
        : 0;

  return clamp(
    0.3 * occScore + 0.25 * regScore + 0.15 * amtScore + 0.15 * recScore + 0.15 * input.matchRate,
    0,
    1,
  );
}

/**
 * Find a step change in price that then persists.
 *
 * Powers "Netflix went from $15.49 to $17.99 in March" — genuinely useful, and
 * only meaningful if a one-off blip does not register as one.
 */
export function detectPriceChanges(members: readonly Member[]): PriceChange[] | undefined {
  if (members.length < 4) return undefined;
  const sorted = [...members].sort((a, b) => (a.date < b.date ? -1 : 1));
  const changes: PriceChange[] = [];

  // Starts at index 2 so the level being left behind can itself be verified.
  for (let i = 2; i < sorted.length; i++) {
    const from = sorted[i - 1]!.amount;
    const to = sorted[i]!.amount;
    const threshold = Math.max(100, Math.abs(from) * 0.1);
    if (Math.abs(to - from) <= threshold) continue;

    // The old price must have been established, not itself a one-off spike.
    // Without this check the RECOVERY from a blip reads as a price change:
    // 15.49, 15.49, 29.99, 15.49, 15.49 would report "went from $29.99 to
    // $15.49" simply because the tail is stable.
    const priorEstablished =
      Math.abs(sorted[i - 2]!.amount - from) <= Math.max(100, Math.abs(from) * 0.1);
    if (!priorEstablished) continue;

    // And the new price must stick: every later amount sits near the new level.
    const rest = sorted.slice(i);
    const persists =
      rest.length >= 2 &&
      rest.every((m) => Math.abs(m.amount - to) <= Math.max(100, Math.abs(to) * 0.1));
    if (persists) changes.push({ at: sorted[i]!.date, fromMinor: from, toMinor: to });
  }

  return changes.length > 0 ? changes : undefined;
}

/**
 * Merge freshly detected series with what is already stored.
 *
 * User decisions always win: a rejected series stays rejected, and a renamed or
 * recategorised one keeps those edits. Without this, every re-scan after an
 * import would resurrect everything the user had already dismissed.
 */
export function mergeWithExisting(
  detected: readonly RecurringSeries[],
  existing: readonly RecurringSeries[],
): { upserts: RecurringSeries[]; removedIds: Uuid[] } {
  const upserts: RecurringSeries[] = [];
  const matchedExisting = new Set<Uuid>();

  for (const fresh of detected) {
    const match = existing.find((e) => {
      if (e.merchantKey !== fresh.merchantKey) return false;
      // Same merchant may host two series (a $9.99 and a $19.99 plan), so also
      // require the amounts to be in the same neighbourhood.
      const tolerance = Math.max(100, Math.abs(e.typicalAmountMinor) * 0.25);
      return Math.abs(e.typicalAmountMinor - fresh.typicalAmountMinor) <= tolerance;
    });

    if (!match) {
      upserts.push(fresh);
      continue;
    }

    matchedExisting.add(match.id);
    upserts.push({
      ...fresh,
      id: match.id,
      // Everything below is a user decision and survives re-detection.
      userState: match.userState,
      displayName: match.displayName !== match.merchantKey ? match.displayName : fresh.displayName,
      categoryId: match.categoryId ?? fresh.categoryId,
      isSubscription: match.userState === 'unreviewed' ? fresh.isSubscription : match.isSubscription,
      detectedAt: match.detectedAt,
      updatedAt: now(),
    });
  }

  // Series that no longer detect but the user confirmed are kept, so a confirmed
  // subscription does not vanish because its last charge aged out of the window.
  const removedIds = existing
    .filter((e) => !matchedExisting.has(e.id) && e.userState === 'unreviewed')
    .map((e) => e.id);

  return { upserts, removedIds };
}

/** Total monthly-equivalent cost of a set of series. */
export function monthlyEquivalent(series: readonly RecurringSeries[]): Minor {
  let total = 0;
  for (const s of series) {
    total += (Math.abs(s.typicalAmountMinor) * occurrencesPerYear(s.cadence)) / 12;
  }
  return Math.round(total);
}
