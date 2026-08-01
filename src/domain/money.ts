/**
 * Money is ALWAYS signed integer minor units (cents for USD).
 *
 * Two rules that the rest of the app depends on:
 *   1. Negative = money out, positive = money in. This matches bank statements.
 *      We never store an unsigned amount plus a separate direction flag — that
 *      duplicates the truth and invites sign bugs.
 *   2. Parsing never goes through floating point. `parseFloat('12.34') * 100`
 *      is 1233.9999999999998, and a single rounding slip here corrupts every
 *      number in the app.
 *
 * `number` is plenty: Number.MAX_SAFE_INTEGER is roughly $90 trillion in cents.
 */

/** Signed integer minor units. Negative = outflow. */
export type Minor = number;

/** Result of parsing a money string from an untrusted source (a CSV cell). */
export type ParseMoneyResult =
  | { ok: true; value: Minor }
  | { ok: false; reason: 'empty' | 'unparseable' };

const DIGITS = /^[0-9]+$/;

function countChar(s: string, ch: string): number {
  let n = 0;
  for (let i = 0; i < s.length; i++) if (s[i] === ch) n++;
  return n;
}

/**
 * Parse a human/bank-formatted money string into signed minor units.
 *
 * Handles the shapes that actually turn up in bank exports:
 *   "1,234.56"  "$1,234.56"  "-45.00"  "(45.00)"  "45.00-"  "+12.34"
 *   ".99"  "1234"  "1.5"  "USD 12.34"  "12.34 CR"  "12.34 DR"
 *
 * Deliberately strict about the fraction: more than `fractionDigits` decimals
 * is truncated, not rounded, and a non-numeric body is rejected rather than
 * coerced. A rejected row belongs in the import error list, never silently at 0.
 */
export function parseMoney(input: string | number | null | undefined, fractionDigits = 2): ParseMoneyResult {
  if (input === null || input === undefined) return { ok: false, reason: 'empty' };

  if (typeof input === 'number') {
    if (!Number.isFinite(input)) return { ok: false, reason: 'unparseable' };
    // A numeric input is a major-unit quantity (e.g. 12.34 dollars). Route it
    // through the string path so it gets the same integer treatment.
    return parseMoney(input.toFixed(fractionDigits + 2), fractionDigits);
  }

  let s = input.trim();
  if (s === '') return { ok: false, reason: 'empty' };

  let negative = false;

  // Accounting parentheses: (45.00) means -45.00
  if (s.startsWith('(') && s.endsWith(')')) {
    negative = true;
    s = s.slice(1, -1).trim();
  }

  // Trailing DR/CR markers used by some exports.
  const crDr = /\s*(CR|DR)\s*$/i.exec(s);
  if (crDr) {
    if (crDr[1]!.toUpperCase() === 'DR') negative = !negative;
    s = s.slice(0, crDr.index).trim();
  }

  // Trailing sign: "45.00-"
  if (s.endsWith('-')) {
    negative = !negative;
    s = s.slice(0, -1).trim();
  } else if (s.endsWith('+')) {
    s = s.slice(0, -1).trim();
  }

  // Leading sign.
  if (s.startsWith('-')) {
    negative = !negative;
    s = s.slice(1).trim();
  } else if (s.startsWith('+')) {
    s = s.slice(1).trim();
  }

  // Strip currency symbols, ISO codes and whitespace (incl. non-breaking and
  // narrow no-break spaces, which appear in some locale-formatted exports).
  s = s
    .replace(/[$€£¥₹]/g, '')
    .replace(/\b[A-Z]{3}\b/g, '')
    .replace(/[\s\u00a0\u202f\u2009]/g, ''); // incl. NBSP and narrow NBSP

  if (s === '') return { ok: false, reason: 'empty' };

  // A second leading sign can surface after symbol stripping ("$-12.34").
  if (s.startsWith('-')) {
    negative = !negative;
    s = s.slice(1);
  } else if (s.startsWith('+')) {
    s = s.slice(1);
  }

  const { whole, fraction } = splitDecimal(s);
  if (whole === null) return { ok: false, reason: 'unparseable' };

  const scale = 10 ** fractionDigits;
  const wholeMinor = (whole === '' ? 0 : Number(whole)) * scale;
  const fracMinor = Number(fraction.slice(0, fractionDigits).padEnd(fractionDigits, '0') || '0');

  if (!Number.isSafeInteger(wholeMinor + fracMinor)) return { ok: false, reason: 'unparseable' };

  const magnitude = wholeMinor + fracMinor;
  return { ok: true, value: negative ? -magnitude : magnitude };
}

/**
 * Split a digits-and-separators string into whole/fraction parts, working out
 * which separator is the decimal point.
 *
 * Rules, in order:
 *   - Both separators present: whichever comes last is the decimal point, the
 *     other groups thousands. Covers "1,234.56" and "1.234,56".
 *   - Repeated separator of one kind: it groups thousands ("1,234,567").
 *   - A single comma with exactly three trailing digits is a thousands group
 *     ("1,234" is 1234, not 1.234). With 1-2 trailing digits it is a decimal.
 *   - A single dot is always the decimal point. US bank exports and OFX use dot
 *     as the decimal separator, so "0.500" is half a dollar, not five hundred.
 */
function splitDecimal(s: string): { whole: string | null; fraction: string } {
  const commas = countChar(s, ',');
  const dots = countChar(s, '.');
  const lastComma = s.lastIndexOf(',');
  const lastDot = s.lastIndexOf('.');

  let decimalIndex = -1;
  if (commas > 0 && dots > 0) {
    decimalIndex = Math.max(lastComma, lastDot);
  } else if (commas === 1) {
    decimalIndex = s.length - lastComma - 1 === 3 ? -1 : lastComma;
  } else if (commas > 1) {
    decimalIndex = -1;
  } else if (dots === 1) {
    decimalIndex = lastDot;
  } else if (dots > 1) {
    decimalIndex = -1;
  }

  const wholeRaw = decimalIndex >= 0 ? s.slice(0, decimalIndex) : s;
  const fractionRaw = decimalIndex >= 0 ? s.slice(decimalIndex + 1) : '';

  const whole = wholeRaw.replace(/[.,]/g, '');
  if (whole !== '' && !DIGITS.test(whole)) return { whole: null, fraction: '' };
  if (fractionRaw !== '' && !DIGITS.test(fractionRaw)) return { whole: null, fraction: '' };
  if (whole === '' && fractionRaw === '') return { whole: null, fraction: '' };

  return { whole, fraction: fractionRaw };
}

/** Convenience wrapper: parse or return a fallback. Use only where a failure is genuinely fine. */
export function parseMoneyOr(input: string | number | null | undefined, fallback: Minor): Minor {
  const r = parseMoney(input);
  return r.ok ? r.value : fallback;
}

/** Parse a user-entered major-unit amount ("12.34") into minor units. */
export function parseMoneyToMinor(input: string): Minor | null {
  const r = parseMoney(input);
  return r.ok ? r.value : null;
}

/** Format minor units for display, e.g. -1234 -> "-$12.34". */
export function formatMoney(
  minor: Minor,
  opts: { currency?: string; locale?: string; signDisplay?: 'auto' | 'never' | 'always' | 'exceptZero' } = {},
): string {
  const { currency = 'USD', locale = 'en-US', signDisplay = 'auto' } = opts;
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
    signDisplay,
  }).format(minor / 100);
}

/** Format the magnitude only, dropping the sign — for "you spent $412.00" copy. */
export function formatAbsMoney(minor: Minor, opts: { currency?: string; locale?: string } = {}): string {
  return formatMoney(Math.abs(minor), { ...opts, signDisplay: 'never' });
}

/** Compact form for chart axes: 1234567 -> "$12.3k". */
export function formatMoneyCompact(minor: Minor, opts: { currency?: string; locale?: string } = {}): string {
  const { currency = 'USD', locale = 'en-US' } = opts;
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
    notation: 'compact',
    maximumFractionDigits: 1,
  }).format(minor / 100);
}

/** Editable major-unit string for form inputs: -1234 -> "12.34" (magnitude only). */
export function minorToInputString(minor: Minor): string {
  return (Math.abs(minor) / 100).toFixed(2);
}

export function sumMinor(values: readonly Minor[]): Minor {
  let total = 0;
  for (const v of values) total += v;
  return total;
}

/** Absolute value, guarding against -0 leaking into keys and comparisons. */
export function absMinor(v: Minor): Minor {
  return v === 0 ? 0 : Math.abs(v);
}

/** Percentage of `part` relative to `whole`, 0 when whole is 0. */
export function ratio(part: Minor, whole: Minor): number {
  if (whole === 0) return 0;
  return part / whole;
}

/** True when two amounts are within `pct` (0..1) of the larger magnitude. */
export function amountsWithin(a: Minor, b: Minor, pct: number, floorMinor = 100): boolean {
  const tolerance = Math.max(floorMinor, Math.abs(a) * pct);
  return Math.abs(a - b) <= tolerance;
}
