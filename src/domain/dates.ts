/**
 * Dates in this app are timezone-free civil dates: the string 'YYYY-MM-DD'.
 *
 * A charge posted on 2026-03-15 posted on 2026-03-15 in every timezone. Storing
 * it as a `Date` or an epoch timestamp guarantees an off-by-one-day bug the first
 * time the user travels or the browser sits west of UTC — the single most common
 * class of bug in personal-finance software.
 *
 * The strings also sort lexicographically == chronologically, so IndexedDB range
 * queries work directly on them with no conversion.
 *
 * The only epoch-millis values in the model are audit fields (createdAt, etc.).
 */

/** 'YYYY-MM-DD' civil date. No time, no timezone. */
export type IsoDate = string;

/** 'YYYY-MM' month key. */
export type MonthKey = string;

/** Epoch milliseconds — audit fields only. */
export type Millis = number;

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MONTH_KEY_RE = /^(\d{4})-(\d{2})$/;

export function isIsoDate(s: unknown): s is IsoDate {
  if (typeof s !== 'string') return false;
  const m = ISO_DATE_RE.exec(s);
  if (!m) return false;
  const [, y, mo, d] = m;
  const year = Number(y);
  const month = Number(mo);
  const day = Number(d);
  if (month < 1 || month > 12) return false;
  return day >= 1 && day <= daysInMonth(year, month);
}

export function isMonthKey(s: unknown): s is MonthKey {
  if (typeof s !== 'string') return false;
  const m = MONTH_KEY_RE.exec(s);
  if (!m) return false;
  const month = Number(m[2]);
  return month >= 1 && month <= 12;
}

/** Days in a 1-indexed month. */
export function daysInMonth(year: number, month: number): number {
  // Day 0 of the next month is the last day of this one. Constructed in local
  // time but only the Y/M/D arithmetic is used, so no timezone exposure.
  return new Date(year, month, 0).getDate();
}

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

/** Build an IsoDate from parts, clamping the day into the month. */
export function makeIsoDate(year: number, month: number, day: number): IsoDate {
  const clampedMonth = Math.min(12, Math.max(1, month));
  const clampedDay = Math.min(Math.max(1, day), daysInMonth(year, clampedMonth));
  return `${String(year).padStart(4, '0')}-${pad2(clampedMonth)}-${pad2(clampedDay)}`;
}

export interface DateParts {
  year: number;
  month: number; // 1-12
  day: number; // 1-31
}

export function toParts(d: IsoDate): DateParts {
  const m = ISO_DATE_RE.exec(d);
  if (!m) throw new Error(`Not an IsoDate: ${JSON.stringify(d)}`);
  return { year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) };
}

/** Today in the user's local calendar. */
export function todayIso(now: Date = new Date()): IsoDate {
  return makeIsoDate(now.getFullYear(), now.getMonth() + 1, now.getDate());
}

/**
 * Convert an IsoDate to a Date pinned at UTC midnight.
 *
 * Only for day arithmetic — never for display, and never round-trip a Date back
 * through local getters. Using UTC here means DST transitions cannot shift a day.
 */
export function toUtcDate(d: IsoDate): Date {
  const { year, month, day } = toParts(d);
  return new Date(Date.UTC(year, month - 1, day));
}

export function fromUtcDate(dt: Date): IsoDate {
  return `${String(dt.getUTCFullYear()).padStart(4, '0')}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
}

const MS_PER_DAY = 86_400_000;

export function addDays(d: IsoDate, n: number): IsoDate {
  return fromUtcDate(new Date(toUtcDate(d).getTime() + n * MS_PER_DAY));
}

/** Whole days from `a` to `b` (negative when b precedes a). */
export function diffDays(a: IsoDate, b: IsoDate): number {
  return Math.round((toUtcDate(b).getTime() - toUtcDate(a).getTime()) / MS_PER_DAY);
}

/**
 * Add calendar months, clamping the day into the target month.
 * Jan 31 + 1 month = Feb 28 (or 29). This clamping is what makes a subscription
 * anchored on the 31st behave correctly in February.
 */
export function addMonths(d: IsoDate, n: number): IsoDate {
  const { year, month, day } = toParts(d);
  const total = year * 12 + (month - 1) + n;
  const targetYear = Math.floor(total / 12);
  const targetMonth = (total % 12) + 1;
  return makeIsoDate(targetYear, targetMonth, day);
}

/** Whole calendar months between two dates, ignoring the day component. */
export function diffCalendarMonths(a: IsoDate, b: IsoDate): number {
  const pa = toParts(a);
  const pb = toParts(b);
  return (pb.year - pa.year) * 12 + (pb.month - pa.month);
}

export function dayOfMonth(d: IsoDate): number {
  return toParts(d).day;
}

/** 0 = Sunday .. 6 = Saturday. */
export function dayOfWeek(d: IsoDate): number {
  return toUtcDate(d).getUTCDay();
}

export function isLastDayOfMonth(d: IsoDate): boolean {
  const { year, month, day } = toParts(d);
  return day === daysInMonth(year, month);
}

export function startOfMonth(d: IsoDate): IsoDate {
  const { year, month } = toParts(d);
  return makeIsoDate(year, month, 1);
}

export function endOfMonth(d: IsoDate): IsoDate {
  const { year, month } = toParts(d);
  return makeIsoDate(year, month, daysInMonth(year, month));
}

// ---------- month keys ----------

export function monthKeyOf(d: IsoDate): MonthKey {
  return d.slice(0, 7);
}

export function monthKeyToday(now: Date = new Date()): MonthKey {
  return monthKeyOf(todayIso(now));
}

export function monthStart(m: MonthKey): IsoDate {
  return `${m}-01`;
}

export function monthEnd(m: MonthKey): IsoDate {
  const year = Number(m.slice(0, 4));
  const month = Number(m.slice(5, 7));
  return makeIsoDate(year, month, daysInMonth(year, month));
}

export function daysInMonthKey(m: MonthKey): number {
  return Number(monthEnd(m).slice(8, 10));
}

export function addMonthKey(m: MonthKey, n: number): MonthKey {
  return monkeyKeyFromIndex(monthKeyIndex(m) + n);
}

/** Months from `a` to `b` (negative when b precedes a). */
export function diffMonthKeys(a: MonthKey, b: MonthKey): number {
  return monthKeyIndex(b) - monthKeyIndex(a);
}

function monthKeyIndex(m: MonthKey): number {
  return Number(m.slice(0, 4)) * 12 + (Number(m.slice(5, 7)) - 1);
}

function monkeyKeyFromIndex(idx: number): MonthKey {
  const year = Math.floor(idx / 12);
  const month = (idx % 12) + 1;
  return `${String(year).padStart(4, '0')}-${pad2(month)}`;
}

/** Inclusive list of month keys from `from` to `to`. */
export function monthKeyRange(from: MonthKey, to: MonthKey): MonthKey[] {
  const out: MonthKey[] = [];
  const end = monthKeyIndex(to);
  for (let i = monthKeyIndex(from); i <= end; i++) out.push(monkeyKeyFromIndex(i));
  return out;
}

/** The `count` month keys ending at `end`, oldest first. */
export function lastNMonths(end: MonthKey, count: number): MonthKey[] {
  if (count <= 0) return [];
  return monthKeyRange(addMonthKey(end, -(count - 1)), end);
}

// ---------- display ----------

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

/** "Mar 15, 2026" — formatted from the civil parts, never through a Date+locale round trip. */
export function formatIsoDate(d: IsoDate, style: 'short' | 'medium' | 'long' | 'weekday' = 'medium'): string {
  const { year, month, day } = toParts(d);
  const name = MONTH_NAMES[month - 1] ?? '';
  switch (style) {
    case 'short':
      return `${pad2(month)}/${pad2(day)}`;
    case 'long':
      return `${name} ${day}, ${year}`;
    case 'weekday': {
      const wd = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][dayOfWeek(d)];
      return `${wd}, ${name.slice(0, 3)} ${day}`;
    }
    case 'medium':
    default:
      return `${name.slice(0, 3)} ${day}, ${year}`;
  }
}

/** "March 2026" */
export function formatMonthKey(m: MonthKey, style: 'long' | 'short' = 'long'): string {
  const year = m.slice(0, 4);
  const month = Number(m.slice(5, 7));
  const name = MONTH_NAMES[month - 1] ?? '';
  return style === 'short' ? `${name.slice(0, 3)} ${year.slice(2)}` : `${name} ${year}`;
}

/** "Today" / "Yesterday" / "Mar 15" — for transaction list day headers. */
export function formatRelativeDay(d: IsoDate, today: IsoDate = todayIso()): string {
  const delta = diffDays(today, d);
  if (delta === 0) return 'Today';
  if (delta === -1) return 'Yesterday';
  if (delta === 1) return 'Tomorrow';
  if (delta < 0 && delta > -7) return formatIsoDate(d, 'weekday');
  const sameYear = d.slice(0, 4) === today.slice(0, 4);
  return sameYear ? formatIsoDate(d, 'medium').replace(/, \d{4}$/, '') : formatIsoDate(d, 'medium');
}

/** "in 3 days" / "5 days ago" / "today" — for renewal dates. */
export function formatDaysUntil(d: IsoDate, today: IsoDate = todayIso()): string {
  const delta = diffDays(today, d);
  if (delta === 0) return 'today';
  if (delta === 1) return 'tomorrow';
  if (delta === -1) return 'yesterday';
  if (delta > 0) return delta < 45 ? `in ${delta} days` : `in ${Math.round(delta / 30)} months`;
  const n = -delta;
  return n < 45 ? `${n} days ago` : `${Math.round(n / 30)} months ago`;
}

/** Clamp a date into an inclusive range. */
export function clampIsoDate(d: IsoDate, min: IsoDate, max: IsoDate): IsoDate {
  if (d < min) return min;
  if (d > max) return max;
  return d;
}
