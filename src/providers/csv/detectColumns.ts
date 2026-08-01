/**
 * CSV column auto-detection.
 *
 * There is deliberately no hardcoded NFCU schema here. Navy Federal's export
 * columns differ by account type and change over time, and any layout we guessed
 * would be wrong for someone. Instead each column is scored on two independent
 * signals — what its header says, and what its values look like — and anything
 * the scoring is unsure about is escalated to the user in the mapping step.
 *
 * Pure: takes parsed rows, returns a proposed mapping. No DOM, no DB.
 */

import { parseMoney } from '@/domain/money';
import type { AmountMode, ImportColumnMap } from '@/domain/types';

// ------------------------------------------------------------ date formats ---

export interface DateFormatSpec {
  id: string;
  /** Returns 'YYYY-MM-DD' or null. */
  parse: (raw: string) => string | null;
  label: string;
}

function pad(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

function valid(y: number, m: number, d: number): string | null {
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  if (y < 1900 || y > 2200) return null;
  const daysIn = new Date(y, m, 0).getDate();
  if (d > daysIn) return null;
  return `${y}-${pad(m)}-${pad(d)}`;
}

function expandYear(y: number): number {
  if (y >= 1900) return y;
  // Two-digit years: 70-99 -> 1970s..1990s, 00-69 -> 2000s..2060s.
  return y >= 70 ? 1900 + y : 2000 + y;
}

const MONTH_NAMES: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
  jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
};

const NUMERIC = /^(\d{1,4})[-/.](\d{1,2})[-/.](\d{1,4})/;

export const DATE_FORMATS: DateFormatSpec[] = [
  {
    id: 'MM/dd/yyyy',
    label: 'MM/DD/YYYY (US)',
    parse: (raw) => {
      const m = NUMERIC.exec(raw.trim());
      if (!m || m[1]!.length === 4) return null;
      return valid(expandYear(Number(m[3])), Number(m[1]), Number(m[2]));
    },
  },
  {
    id: 'dd/MM/yyyy',
    label: 'DD/MM/YYYY (international)',
    parse: (raw) => {
      const m = NUMERIC.exec(raw.trim());
      if (!m || m[1]!.length === 4) return null;
      return valid(expandYear(Number(m[3])), Number(m[2]), Number(m[1]));
    },
  },
  {
    id: 'yyyy-MM-dd',
    label: 'YYYY-MM-DD (ISO)',
    parse: (raw) => {
      const m = NUMERIC.exec(raw.trim());
      if (!m || m[1]!.length !== 4) return null;
      return valid(Number(m[1]), Number(m[2]), Number(m[3]));
    },
  },
  {
    id: 'yyyyMMdd',
    label: 'YYYYMMDD',
    parse: (raw) => {
      const m = /^(\d{4})(\d{2})(\d{2})$/.exec(raw.trim());
      if (!m) return null;
      return valid(Number(m[1]), Number(m[2]), Number(m[3]));
    },
  },
  {
    id: 'MMM d, yyyy',
    label: 'Mon D, YYYY',
    parse: (raw) => {
      const m = /^([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{2,4})$/.exec(raw.trim());
      if (!m) return null;
      const month = MONTH_NAMES[m[1]!.slice(0, 3).toLowerCase()];
      if (!month) return null;
      return valid(expandYear(Number(m[3])), month, Number(m[2]));
    },
  },
  {
    id: 'd MMM yyyy',
    label: 'D Mon YYYY',
    parse: (raw) => {
      const m = /^(\d{1,2})\s+([A-Za-z]{3,9})\.?\s+(\d{2,4})$/.exec(raw.trim());
      if (!m) return null;
      const month = MONTH_NAMES[m[2]!.slice(0, 3).toLowerCase()];
      if (!month) return null;
      return valid(expandYear(Number(m[3])), month, Number(m[1]));
    },
  },
];

export function parseDateWith(format: string, raw: string): string | null {
  const spec = DATE_FORMATS.find((f) => f.id === format);
  return spec ? spec.parse(raw) : null;
}

// --------------------------------------------------------------- scoring ---

/** Normalise a header cell for pattern matching: lowercase, alphanumeric only. */
export function normalizeHeader(header: string): string {
  return header
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '')
    .trim();
}

/**
 * Fingerprint of a header row. Sorted so that a bank reordering columns between
 * exports still resolves to the same saved profile.
 */
export function headerFingerprint(headers: readonly string[]): string {
  return [...headers.map(normalizeHeader)].filter(Boolean).sort().join('|');
}

const HEADER_PATTERNS = {
  postedDate: [/^post(ing|ed)?date$/, /^settlementdate$/, /^effectivedate$/, /^date$/, /^trandate$/],
  transactionDate: [/^transactiondate$/, /^authdate$/, /^tradedate$/, /^originationdate$/, /^purchasedate$/],
  description: [/^description$/, /^payee$/, /^merchant$/, /^name$/, /^details$/, /^transaction$/, /^narrative$/],
  memo: [/^memo$/, /^notes?$/, /^comments?$/, /^extradescription$/, /^reference$/],
  amount: [/^amount$/, /^transactionamount$/, /^amt$/, /^value$/],
  debit: [/^(amount)?debits?$/, /^withdrawals?$/, /^paymentsanddebits$/, /^charges$/, /^moneyout$/],
  credit: [/^(amount)?credits?$/, /^deposits?$/, /^depositscredits$/, /^payments$/, /^moneyin$/],
  type: [/^type$/, /^transactiontype$/, /^debitcredit$/, /^drcr$/, /^crdr$/],
  balance: [/^balance$/, /^runningbalance$/, /^endingbalance$/, /^currentbalance$/],
  checkNumber: [/^check(no|num|number)?$/, /^no$/, /^serial$/],
  category: [/^category$/, /^bankcategory$/, /^classification$/],
} as const;

type FieldName = keyof typeof HEADER_PATTERNS;

function headerScore(field: FieldName, header: string): number {
  const normalized = normalizeHeader(header);
  if (!normalized) return 0;
  for (const pattern of HEADER_PATTERNS[field]) {
    if (pattern.test(normalized)) return 1;
  }
  // A weaker partial match, so an unfamiliar header like "postdatetime" still
  // gets some credit rather than being invisible to the scorer.
  for (const pattern of HEADER_PATTERNS[field]) {
    const literal = pattern.source.replace(/[$^?()|\\]|\[.*?\]|\{.*?\}|[+*]/g, '');
    if (literal.length >= 4 && normalized.includes(literal)) return 0.55;
  }
  return 0;
}

export interface ColumnStats {
  header: string;
  values: string[];
  nonEmpty: number;
  /** Best date format and the fraction of values it parses. */
  dateFormat?: string;
  dateRate: number;
  /** Fraction of values that look like money. */
  moneyRate: number;
  /** Fraction of non-empty values that are distinct. */
  distinctRate: number;
  averageLength: number;
  numericValues: number[];
  /** True when every parsed date has a day component <= 12. */
  allDaysAmbiguous: boolean;
}

const MONEY_RE = /^\(?[-+]?\s*[$€£¥]?\s*[\d,]+(\.\d{1,4})?\s*\)?-?\s*(CR|DR)?$/i;

export function analyzeColumn(header: string, values: readonly string[]): ColumnStats {
  const nonEmptyValues = values.map((v) => v ?? '').filter((v) => v.trim() !== '');
  const nonEmpty = nonEmptyValues.length;

  let bestFormat: string | undefined;
  let bestRate = 0;
  let ambiguous = true;

  for (const spec of DATE_FORMATS) {
    let hits = 0;
    let allSmallDays = true;
    for (const v of nonEmptyValues) {
      const parsed = spec.parse(v);
      if (!parsed) continue;
      hits++;
      // For US/international ambiguity we care about the FIRST numeric field:
      // if any leading component exceeds 12 the layout is decidable.
      const lead = /^(\d{1,4})[-/.](\d{1,2})/.exec(v.trim());
      if (lead && Number(lead[1]) > 12 && lead[1]!.length !== 4) allSmallDays = false;
      const second = lead ? Number(/^(\d{1,4})[-/.](\d{1,2})/.exec(v.trim())?.[2] ?? 0) : 0;
      if (second > 12) allSmallDays = false;
    }
    const rate = nonEmpty === 0 ? 0 : hits / nonEmpty;
    if (rate > bestRate) {
      bestRate = rate;
      bestFormat = spec.id;
      ambiguous = allSmallDays;
    }
  }

  let moneyHits = 0;
  const numericValues: number[] = [];
  for (const v of nonEmptyValues) {
    if (!MONEY_RE.test(v.trim())) continue;
    const parsed = parseMoney(v);
    if (parsed.ok) {
      moneyHits++;
      numericValues.push(parsed.value);
    }
  }

  const distinct = new Set(nonEmptyValues).size;
  const totalLength = nonEmptyValues.reduce((s, v) => s + v.length, 0);

  return {
    header,
    values: [...values],
    nonEmpty,
    dateFormat: bestFormat,
    dateRate: bestRate,
    moneyRate: nonEmpty === 0 ? 0 : moneyHits / nonEmpty,
    distinctRate: nonEmpty === 0 ? 0 : distinct / nonEmpty,
    averageLength: nonEmpty === 0 ? 0 : totalLength / nonEmpty,
    numericValues,
    allDaysAmbiguous: ambiguous && bestRate > 0,
  };
}

/**
 * Tell a running-balance column apart from an amount column.
 *
 * A balance column's successive differences approximate the amount column's
 * values, and its magnitudes are typically far larger. Without this check a
 * "Balance" column gets picked as the amount and every figure in the app is
 * wrong in a way that looks plausible.
 */
function looksLikeBalance(candidate: ColumnStats, others: ColumnStats[]): boolean {
  if (candidate.numericValues.length < 4) return false;

  const diffs: number[] = [];
  for (let i = 1; i < candidate.numericValues.length; i++) {
    diffs.push(candidate.numericValues[i]! - candidate.numericValues[i - 1]!);
  }

  for (const other of others) {
    if (other === candidate) continue;
    if (other.numericValues.length < diffs.length) continue;
    let matches = 0;
    for (let i = 0; i < diffs.length; i++) {
      const expected = other.numericValues[i + 1];
      if (expected === undefined) continue;
      if (Math.abs(diffs[i]! - expected) <= 1) matches++;
    }
    if (matches / diffs.length >= 0.7) return true;
  }

  // Fallback signal: all one sign and an order of magnitude larger than any
  // other money column.
  const allPositive = candidate.numericValues.every((v) => v >= 0);
  const maxOther = Math.max(
    0,
    ...others.filter((o) => o !== candidate).flatMap((o) => o.numericValues.map(Math.abs)),
  );
  const minSelf = Math.min(...candidate.numericValues.map(Math.abs));
  return allPositive && maxOther > 0 && minSelf > maxOther * 5;
}

/** Two money columns that are mutually exclusive per row are a debit/credit pair. */
function isDebitCreditPair(a: ColumnStats, b: ColumnStats): boolean {
  const rows = Math.min(a.values.length, b.values.length);
  if (rows < 3) return false;
  let exclusive = 0;
  let bothBlank = 0;
  for (let i = 0; i < rows; i++) {
    const av = (a.values[i] ?? '').trim();
    const bv = (b.values[i] ?? '').trim();
    if (av === '' && bv === '') {
      bothBlank++;
      continue;
    }
    if ((av === '') !== (bv === '')) exclusive++;
  }
  const considered = rows - bothBlank;
  return considered >= 3 && exclusive / considered >= 0.8;
}

export interface DetectionResult {
  columns: ImportColumnMap;
  amount: AmountMode;
  dateFormat: string;
  confidence: Record<string, number>;
  dateFormatAmbiguous: boolean;
  dateFormatCandidates: string[];
}

const DEBIT_TYPE_VALUES = ['debit', 'dr', 'withdrawal', 'w', 'payment', 'purchase'];
const CREDIT_TYPE_VALUES = ['credit', 'cr', 'deposit', 'd'];

export function detectColumns(headers: readonly string[], rows: ReadonlyArray<Record<string, string>>): DetectionResult {
  const stats = headers.map((h) => analyzeColumn(h, rows.map((r) => r[h] ?? '')));
  const confidence: Record<string, number> = {};

  const pick = (field: FieldName, valueScore: (s: ColumnStats) => number, used: Set<string>) => {
    let best: ColumnStats | undefined;
    let bestScore = 0;
    for (const s of stats) {
      if (used.has(s.header)) continue;
      const score = headerScore(field, s.header) * 0.6 + valueScore(s) * 0.4;
      if (score > bestScore) {
        bestScore = score;
        best = s;
      }
    }
    if (best && bestScore > 0.2) {
      confidence[field] = Math.min(1, bestScore);
      return best;
    }
    return undefined;
  };

  const used = new Set<string>();

  // --- dates ---
  const dateScore = (s: ColumnStats) => (s.dateRate >= 0.8 ? s.dateRate : 0);
  const posted = pick('postedDate', dateScore, used);
  if (posted) used.add(posted.header);
  const transactionDate = pick('transactionDate', dateScore, used);
  if (transactionDate) used.add(transactionDate.header);

  // A file with two date columns often labels the earlier one "Transaction" and
  // the later one "Posted". If only one was matched as posted but another
  // date-like column exists, keep it as the authorisation date.
  const dateFormat = posted?.dateFormat ?? transactionDate?.dateFormat ?? 'MM/dd/yyyy';
  const ambiguous = Boolean(posted?.allDaysAmbiguous);
  const candidates = ambiguous ? ['MM/dd/yyyy', 'dd/MM/yyyy'] : [dateFormat];

  // --- money columns ---
  const moneyColumns = stats.filter((s) => s.moneyRate >= 0.7 && s.dateRate < 0.5);
  const balance = moneyColumns.find((s) => headerScore('balance', s.header) > 0.5 || looksLikeBalance(s, moneyColumns));
  if (balance) {
    used.add(balance.header);
    confidence.balance = 0.8;
  }

  const spendable = moneyColumns.filter((s) => s !== balance);

  let amount: AmountMode | undefined;

  // debit/credit pair
  outer: for (const a of spendable) {
    for (const b of spendable) {
      if (a === b) continue;
      const aIsDebit = headerScore('debit', a.header) > 0.5;
      const bIsCredit = headerScore('credit', b.header) > 0.5;
      if ((aIsDebit && bIsCredit) || isDebitCreditPair(a, b)) {
        // Orient the pair: whichever header reads as debit is the outflow.
        const debit = aIsDebit || !bIsCredit ? a : b;
        const credit = debit === a ? b : a;
        amount = { kind: 'debit-credit', debitColumn: debit.header, creditColumn: credit.header };
        used.add(debit.header);
        used.add(credit.header);
        confidence.amount = aIsDebit && bIsCredit ? 0.95 : 0.7;
        break outer;
      }
    }
  }

  // single signed column, possibly with a type column
  if (!amount) {
    const single =
      spendable.find((s) => headerScore('amount', s.header) > 0.5) ?? spendable[0];
    if (single) {
      used.add(single.header);
      const typeColumn = stats.find(
        (s) => !used.has(s.header) && headerScore('type', s.header) > 0.5 && s.distinctRate < 0.3,
      );
      const hasNegatives = single.numericValues.some((v) => v < 0);

      if (typeColumn && !hasNegatives) {
        used.add(typeColumn.header);
        amount = {
          kind: 'signed-by-type',
          amountColumn: single.header,
          typeColumn: typeColumn.header,
          debitValues: DEBIT_TYPE_VALUES,
          creditValues: CREDIT_TYPE_VALUES,
        };
        confidence.amount = 0.85;
      } else {
        amount = { kind: 'single', amountColumn: single.header, negateAll: false };
        confidence.amount = headerScore('amount', single.header) > 0.5 ? 0.9 : 0.5;
      }
    }
  }

  // --- description ---
  const descriptionScore = (s: ColumnStats) => {
    if (s.moneyRate > 0.5 || s.dateRate > 0.5) return 0;
    const lengthScore = Math.min(1, s.averageLength / 20);
    return s.distinctRate * 0.6 + lengthScore * 0.4;
  };
  const description = pick('description', descriptionScore, used);
  if (description) used.add(description.header);

  const memo = pick('memo', descriptionScore, used);
  if (memo) used.add(memo.header);

  const checkNumber = pick('checkNumber', (s) => (s.distinctRate > 0.4 && s.averageLength <= 6 ? 0.5 : 0), used);
  if (checkNumber) used.add(checkNumber.header);

  const category = pick('category', (s) => (s.distinctRate < 0.4 && s.averageLength > 3 ? 0.5 : 0), used);
  if (category) used.add(category.header);

  const columns: ImportColumnMap = {
    postedDate: posted?.header ?? transactionDate?.header ?? headers[0] ?? '',
    transactionDate: posted && transactionDate ? transactionDate.header : undefined,
    description: description?.header ?? headers.find((h) => !used.has(h)) ?? headers[0] ?? '',
    memo: memo?.header,
    balance: balance?.header,
    checkNumber: checkNumber?.header,
    category: category?.header,
  };

  if (!confidence.postedDate) confidence.postedDate = 0;
  if (!confidence.description) confidence.description = 0;
  if (!confidence.amount) confidence.amount = 0;

  return {
    columns,
    amount: amount ?? { kind: 'single', amountColumn: headers[0] ?? '', negateAll: false },
    dateFormat,
    confidence,
    dateFormatAmbiguous: ambiguous,
    dateFormatCandidates: candidates,
  };
}

/** Column stats exposed so the mapping UI can show samples and reasoning. */
export function columnStats(headers: readonly string[], rows: ReadonlyArray<Record<string, string>>): ColumnStats[] {
  return headers.map((h) => analyzeColumn(h, rows.map((r) => r[h] ?? '')));
}
