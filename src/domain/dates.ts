/**
 * Dates in this app are timezone-free civil dates: the string 'YYYY-MM-DD'.
 *
 * An inspection done on 2026-03-15 happened on 2026-03-15 in every timezone.
 * Storing it as a `Date` or an epoch timestamp guarantees an off-by-one-day bug
 * the first time a driver crosses a timezone line — which is what truck drivers
 * do for a living.
 *
 * The strings also sort lexicographically == chronologically, so IndexedDB range
 * queries work directly on them with no conversion.
 *
 * The only epoch-millis values in the model are audit fields and signature
 * timestamps (createdAt, signedAt, etc.).
 */

/** 'YYYY-MM-DD' civil date. No time, no timezone. */
export type IsoDate = string;

/** Epoch milliseconds — audit fields and signature timestamps only. */
export type Millis = number;

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const HHMM_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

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

/** 'HH:mm' 24-hour wall-clock time. */
export function isHHmm(s: unknown): s is string {
  return typeof s === 'string' && HHMM_RE.test(s);
}

/** Days in a 1-indexed month. */
export function daysInMonth(year: number, month: number): number {
  // Day 0 of the next month is the last day of this one. Constructed in local
  // time but only the Y/M/D arithmetic is used, so no timezone exposure.
  return new Date(year, month, 0).getDate();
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

/** The current wall-clock time as 'HH:mm'. */
export function nowHHmm(now: Date = new Date()): string {
  return `${pad2(now.getHours())}:${pad2(now.getMinutes())}`;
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

/** 0 = Sunday .. 6 = Saturday. */
export function dayOfWeek(d: IsoDate): number {
  return toUtcDate(d).getUTCDay();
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

/** "Today" / "Yesterday" / "Mar 15" — for list day headers. */
export function formatRelativeDay(d: IsoDate, today: IsoDate = todayIso()): string {
  const delta = diffDays(today, d);
  if (delta === 0) return 'Today';
  if (delta === -1) return 'Yesterday';
  if (delta === 1) return 'Tomorrow';
  if (delta < 0 && delta > -7) return formatIsoDate(d, 'weekday');
  const sameYear = d.slice(0, 4) === today.slice(0, 4);
  return sameYear ? formatIsoDate(d, 'medium').replace(/, \d{4}$/, '') : formatIsoDate(d, 'medium');
}

/**
 * "Mar 15, 2026, 2:41 PM" — for signature timestamps.
 *
 * Signature stamps are the one place a local-time render of an epoch value is
 * correct: the question they answer is "when did this person sign", and the
 * honest answer is the wall clock where they stood.
 */
export function formatMillis(at: Millis): string {
  const dt = new Date(at);
  const date = formatIsoDate(todayIso(dt));
  let h = dt.getHours();
  const suffix = h >= 12 ? 'PM' : 'AM';
  h = h % 12 === 0 ? 12 : h % 12;
  return `${date}, ${h}:${pad2(dt.getMinutes())} ${suffix}`;
}

/** "07:20" -> "7:20 AM" for display. Invalid input comes back unchanged. */
export function formatHHmm(t: string): string {
  const m = HHMM_RE.exec(t);
  if (!m) return t;
  let h = Number(m[1]);
  const suffix = h >= 12 ? 'PM' : 'AM';
  h = h % 12 === 0 ? 12 : h % 12;
  return `${h}:${m[2]} ${suffix}`;
}
