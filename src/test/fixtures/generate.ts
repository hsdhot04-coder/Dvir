/**
 * Deterministic fixture generator.
 *
 * Seeded (mulberry32) rather than Math.random, so fixtures are reproducible and
 * a diff in expected output means a real behaviour change rather than noise.
 *
 * Produces one realistic transaction stream, then serialises it into several
 * different file shapes. That is the point: the same data emitted as differently
 * named columns, different sign conventions and different formats is what proves
 * the detector is not overfitted to one guessed NFCU layout.
 *
 * These shapes are HYPOTHETICAL. Navy Federal's real export has not been seen.
 * When a real one is available it should be added here (with amounts scrubbed)
 * and the detector validated against it.
 */

export interface GeneratedTxn {
  postedDate: string;
  transactionDate?: string;
  amountMinor: number;
  description: string;
  memo?: string;
  fitId: string;
  checkNumber?: string;
}

/** Small, fast, seedable PRNG. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pad(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

function iso(y: number, m: number, d: number): string {
  const days = new Date(y, m, 0).getDate();
  return `${y}-${pad(m)}-${pad(Math.min(d, days))}`;
}

function addMonths(y: number, m: number, n: number): [number, number] {
  const total = y * 12 + (m - 1) + n;
  return [Math.floor(total / 12), (total % 12) + 1];
}

const NOISE_MERCHANTS: Array<[string, number, number]> = [
  ['POS DEBIT VISA CHECKCARD SQ *BLUE BOTTLE COFF SAN FRANCISCO CA', 450, 750],
  ['TST* CHIPOTLE 1842        DENVER      CO', 1100, 1600],
  ['AMZN Mktp US*2K4LM9RT3    AMZN.COM/BILL WA', 1200, 8900],
  ['KROGER #0442 AUSTIN TX', 3500, 14500],
  ['SHELL OIL 574412300 DENVER CO', 3200, 6800],
  ['STARBUCKS STORE 09321 DENVER CO', 425, 890],
  ['TARGET T-1842 DENVER CO', 1800, 12000],
  ['UBER TRIP HELP.UBER.COM CA', 900, 3400],
  ['TRADER JOE’S #445 DENVER CO', 2200, 9800],
  ['PANDA EXPRESS 2201 DENVER CO', 950, 1850],
];

export interface GeneratedData {
  transactions: GeneratedTxn[];
  /** Subscriptions the generator planted, so recurrence tests know the truth. */
  expectedSeries: Array<{
    merchant: string;
    cadence: string;
    amountMinor: number;
    occurrences: number;
  }>;
}

/**
 * Build ~14 months of realistic activity.
 *
 * Deliberately includes the awkward cases: a subscription anchored on the 31st,
 * a mid-stream price rise, a variable utility bill, a skipped month, an exact
 * duplicate pair on one day, a refund, and card payments that must not be
 * counted as spending.
 */
export interface GenerateOptions {
  /** First month of the stream. Fixed by default so unit tests stay stable. */
  startYear?: number;
  startMonth?: number;
  months?: number;
}

export function generateStream(seed = 20260401, options: GenerateOptions = {}): GeneratedData {
  const rand = mulberry32(seed);
  const txns: GeneratedTxn[] = [];
  let fit = 1;

  const push = (t: Omit<GeneratedTxn, 'fitId'>) => {
    txns.push({ ...t, fitId: `FIT${String(fit++).padStart(8, '0')}` });
  };

  const startYear = options.startYear ?? 2025;
  const startMonth = options.startMonth ?? 2;
  const MONTHS = options.months ?? 14;

  const between = (lo: number, hi: number) => lo + Math.floor(rand() * (hi - lo));

  for (let i = 0; i < MONTHS; i++) {
    const [y, m] = addMonths(startYear, startMonth, i);

    // Biweekly payroll, slight variation.
    for (const day of [5, 19]) {
      push({
        postedDate: iso(y, m, day),
        amountMinor: between(248000, 256000),
        description: 'NAVY FEDERAL CU DIRECT DEP PAYROLL',
      });
    }

    // A second income stream, so the cash-flow diagram's left column has more
    // than one band to show.
    push({
      postedDate: iso(y, m, 11),
      amountMinor: between(60000, 140000),
      description: 'STRIPE TRANSFER CONSULTING INVOICE',
    });

    // Quarterly interest, exercising a low-frequency income source.
    if (i % 3 === 0) {
      push({
        postedDate: iso(y, m, 28),
        amountMinor: between(800, 4200),
        description: 'NAVY FEDERAL SAVINGS INTEREST PAID',
      });
    }

    // Rent on the 1st, fixed.
    push({ postedDate: iso(y, m, 1), amountMinor: -185000, description: 'PROPERTY MGMT RENT ACH DEBIT' });

    // Netflix on the 12th, with a price rise partway through.
    push({
      postedDate: iso(y, m, 12),
      amountMinor: i < 8 ? -1549 : -1799,
      description: 'NETFLIX.COM 866-579-7172 CA',
    });

    // Spotify on the 3rd — except one skipped month, which must not end the series.
    if (i !== 6) {
      push({ postedDate: iso(y, m, 3), amountMinor: -1199, description: 'SPOTIFY USA NEW YORK NY' });
    }

    // A subscription anchored on the 31st, so it clamps in short months.
    push({ postedDate: iso(y, m, 31), amountMinor: -299, description: 'APPLE.COM/BILL ICLOUD' });

    // Variable utility.
    push({
      postedDate: iso(y, m, between(14, 19)),
      amountMinor: -between(6500, 14500),
      description: 'CITY UTILITIES ONLINE PMT',
    });

    // Gym, monthly.
    push({ postedDate: iso(y, m, 8), amountMinor: -2499, description: 'PLANET FITNESS CLUB FEES' });

    // High-frequency noise.
    const noiseCount = between(14, 26);
    for (let n = 0; n < noiseCount; n++) {
      const entry = NOISE_MERCHANTS[Math.floor(rand() * NOISE_MERCHANTS.length)]!;
      push({
        postedDate: iso(y, m, between(1, 28)),
        amountMinor: -between(entry[1], entry[2]),
        description: entry[0],
      });
    }

    // Credit-card payment: a transfer, not spending. Counting it would inflate
    // the month by the whole card balance.
    push({
      postedDate: iso(y, m, 22),
      amountMinor: -between(40000, 90000),
      description: 'ONLINE PAYMENT THANK YOU VISA',
    });
  }

  // Annual renewals.
  push({ postedDate: iso(2025, 6, 14), amountMinor: -13900, description: 'AMAZON PRIME MEMBERSHIP' });
  push({ postedDate: iso(2026, 6, 14), amountMinor: -13900, description: 'AMAZON PRIME MEMBERSHIP' });

  // Two genuine identical charges on the same day — not duplicates.
  push({ postedDate: iso(2026, 1, 14), amountMinor: -475, description: 'SQ *BLUE BOTTLE COFF SF CA' });
  push({ postedDate: iso(2026, 1, 14), amountMinor: -475, description: 'SQ *BLUE BOTTLE COFF SF CA' });

  // A refund, which should reduce its category's spend rather than read as income.
  push({ postedDate: iso(2026, 2, 9), amountMinor: 8000, description: 'TARGET T-1842 REFUND DENVER CO' });

  // A check.
  push({
    postedDate: iso(2026, 2, 17),
    amountMinor: -12500,
    description: 'CHECK 1042',
    checkNumber: '1042',
  });

  txns.sort((a, b) => (a.postedDate < b.postedDate ? -1 : a.postedDate > b.postedDate ? 1 : 0));

  return {
    transactions: txns,
    expectedSeries: [
      { merchant: 'NAVY FEDERAL', cadence: 'semimonthly', amountMinor: -252000, occurrences: MONTHS * 2 },
      { merchant: 'NETFLIX', cadence: 'monthly', amountMinor: -1549, occurrences: MONTHS },
      { merchant: 'SPOTIFY', cadence: 'monthly', amountMinor: -1199, occurrences: MONTHS - 1 },
      { merchant: 'APPLE', cadence: 'monthly', amountMinor: -299, occurrences: MONTHS },
      { merchant: 'PLANET FITNESS', cadence: 'monthly', amountMinor: -2499, occurrences: MONTHS },
    ],
  };
}

// ------------------------------------------------------------ serialisers ---

function usDate(isoDate: string): string {
  const [y, m, d] = isoDate.split('-');
  return `${m}/${d}/${y}`;
}

function money(minor: number): string {
  return (Math.abs(minor) / 100).toFixed(2);
}

function csvCell(value: string): string {
  return /[",\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

function csvRows(rows: string[][]): string {
  return rows.map((r) => r.map(csvCell).join(',')).join('\n') + '\n';
}

/** Shape A: separate debit and credit columns, plus a running balance. */
export function toCsvCheckingA(data: GeneratedData): string {
  const rows: string[][] = [
    ['Date', 'Transaction ID', 'Description', 'Memo', 'Amount Debit', 'Amount Credit', 'Balance'],
  ];
  let balance = 420000;
  for (const t of data.transactions) {
    balance += t.amountMinor;
    rows.push([
      usDate(t.postedDate),
      t.fitId,
      t.description,
      t.memo ?? '',
      t.amountMinor < 0 ? money(t.amountMinor) : '',
      t.amountMinor > 0 ? money(t.amountMinor) : '',
      money(balance),
    ]);
  }
  return csvRows(rows);
}

/** Shape B: the same account, different column names and order, one signed column. */
export function toCsvCheckingB(data: GeneratedData): string {
  const rows: string[][] = [['Posting Date', 'Payee', 'Amount', 'Running Balance', 'Check No.']];
  let balance = 420000;
  for (const t of data.transactions) {
    balance += t.amountMinor;
    rows.push([
      usDate(t.postedDate),
      t.description,
      (t.amountMinor / 100).toFixed(2),
      money(balance),
      t.checkNumber ?? '',
    ]);
  }
  return csvRows(rows);
}

/** Shape C: a credit card that reports purchases as POSITIVE numbers. */
export function toCsvCredit(data: GeneratedData): string {
  const rows: string[][] = [
    ['Transaction Date', 'Posted Date', 'Description', 'Category', 'Amount'],
  ];
  for (const t of data.transactions.slice(0, 120)) {
    rows.push([
      usDate(t.postedDate),
      usDate(t.postedDate),
      t.description,
      'Merchandise',
      // Sign inverted on purpose: this is the case the wizard must catch.
      (-t.amountMinor / 100).toFixed(2),
    ]);
  }
  return csvRows(rows);
}

/** Shape D: metadata lines before the real header. */
export function toCsvWithPreamble(data: GeneratedData): string {
  const body = toCsvCheckingA(data);
  return `Navy Federal Credit Union\nAccount Number: ****1234\nStatement Period: 02/01/2025 - 04/01/2026\n\n${body}`;
}

/** Shape E: every date has a day of 12 or less, so MM/DD vs DD/MM is undecidable. */
export function toCsvAmbiguousDates(data: GeneratedData): string {
  const rows: string[][] = [['Date', 'Description', 'Amount']];
  const ambiguous = data.transactions.filter((t) => Number(t.postedDate.slice(8, 10)) <= 12).slice(0, 40);
  for (const t of ambiguous) {
    rows.push([usDate(t.postedDate), t.description, (t.amountMinor / 100).toFixed(2)]);
  }
  return csvRows(rows);
}

/** A date-bounded slice, for the overlapping re-import test. */
export function toCsvRange(data: GeneratedData, from: string, to: string): string {
  const rows: string[][] = [['Date', 'Description', 'Amount']];
  for (const t of data.transactions) {
    if (t.postedDate < from || t.postedDate > to) continue;
    rows.push([usDate(t.postedDate), t.description, (t.amountMinor / 100).toFixed(2)]);
  }
  return csvRows(rows);
}

/** OFX 1.0.2 SGML with unclosed leaf tags and timezone-suffixed timestamps. */
export function toOfx1(data: GeneratedData, limit = 60): string {
  const body = data.transactions
    .slice(0, limit)
    .map(
      (t) => `<STMTTRN>
<TRNTYPE>${t.amountMinor < 0 ? 'DEBIT' : 'CREDIT'}
<DTPOSTED>${t.postedDate.replace(/-/g, '')}000000.000[-5:EST]
<TRNAMT>${(t.amountMinor / 100).toFixed(2)}
<FITID>${t.fitId}
<NAME>${t.description.slice(0, 32)}
${t.checkNumber ? `<CHECKNUM>${t.checkNumber}\n` : ''}</STMTTRN>`,
    )
    .join('\n');

  return `OFXHEADER:100
DATA:OFXSGML
VERSION:102
SECURITY:NONE
ENCODING:USASCII
CHARSET:1252
COMPRESSION:NONE
OLDFILEUID:NONE
NEWFILEUID:NONE

<OFX>
<SIGNONMSGSRSV1>
<SONRS>
<STATUS>
<CODE>0
<SEVERITY>INFO
</STATUS>
<DTSERVER>20260401120000.000[-5:EST]
<LANGUAGE>ENG
</SONRS>
</SIGNONMSGSRSV1>
<BANKMSGSRSV1>
<STMTTRNRS>
<TRNUID>1
<STATUS>
<CODE>0
<SEVERITY>INFO
</STATUS>
<STMTRS>
<CURDEF>USD
<BANKACCTFROM>
<BANKID>256074974
<ACCTID>1234567890
<ACCTTYPE>CHECKING
</BANKACCTFROM>
<BANKTRANLIST>
<DTSTART>20250201000000.000[-5:EST]
<DTEND>20260401000000.000[-5:EST]
${body}
</BANKTRANLIST>
<LEDGERBAL>
<BALAMT>4200.00
<DTASOF>20260401000000.000[-5:EST]
</LEDGERBAL>
</STMTRS>
</STMTTRNRS>
</BANKMSGSRSV1>
</OFX>
`;
}

/** The same data as well-formed OFX 2.x XML. */
export function toOfx2(data: GeneratedData, limit = 20): string {
  const body = data.transactions
    .slice(0, limit)
    .map(
      (t) => `      <STMTTRN>
        <TRNTYPE>${t.amountMinor < 0 ? 'DEBIT' : 'CREDIT'}</TRNTYPE>
        <DTPOSTED>${t.postedDate.replace(/-/g, '')}120000.000</DTPOSTED>
        <TRNAMT>${(t.amountMinor / 100).toFixed(2)}</TRNAMT>
        <FITID>${t.fitId}</FITID>
        <NAME>${t.description.slice(0, 32).replace(/&/g, '&amp;')}</NAME>
      </STMTTRN>`,
    )
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8" standalone="no"?>
<?OFX OFXHEADER="200" VERSION="211" SECURITY="NONE" OLDFILEUID="NONE" NEWFILEUID="NONE"?>
<OFX>
  <BANKMSGSRSV1>
    <STMTTRNRS>
      <STMTRS>
        <CURDEF>USD</CURDEF>
        <BANKACCTFROM>
          <ACCTID>1234567890</ACCTID>
          <ACCTTYPE>CHECKING</ACCTTYPE>
        </BANKACCTFROM>
        <BANKTRANLIST>
${body}
        </BANKTRANLIST>
      </STMTRS>
    </STMTTRNRS>
  </BANKMSGSRSV1>
</OFX>
`;
}

/** A two-account file, to prove every statement block is read. */
export function toOfxMultiAccount(): string {
  return `OFXHEADER:100
DATA:OFXSGML
VERSION:102

<OFX>
<BANKMSGSRSV1>
<STMTTRNRS>
<STMTRS>
<CURDEF>USD
<BANKACCTFROM>
<ACCTID>1111111111
<ACCTTYPE>CHECKING
</BANKACCTFROM>
<BANKTRANLIST>
<STMTTRN>
<TRNTYPE>DEBIT
<DTPOSTED>20260315000000.000[-5:EST]
<TRNAMT>-25.00
<FITID>CHK-1
<NAME>KROGER
</STMTTRN>
</BANKTRANLIST>
</STMTRS>
</STMTTRNRS>
</BANKMSGSRSV1>
<CREDITCARDMSGSRSV1>
<CCSTMTTRNRS>
<CCSTMTRS>
<CURDEF>USD
<CCACCTFROM>
<ACCTID>4444333322221111
</CCACCTFROM>
<BANKTRANLIST>
<STMTTRN>
<TRNTYPE>DEBIT
<DTPOSTED>20260316000000.000[-5:EST]
<TRNAMT>-42.50
<FITID>CC-1
<NAME>AMAZON
</STMTTRN>
</BANKTRANLIST>
</CCSTMTRS>
</CCSTMTTRNRS>
</CREDITCARDMSGSRSV1>
</OFX>
`;
}

/**
 * Windows-1252 bytes, so decoding as UTF-8 produces mojibake.
 * Returns raw bytes rather than a string — the encoding is the point.
 */
export function toOfxWindows1252(): Uint8Array {
  const text = `OFXHEADER:100
DATA:OFXSGML
VERSION:102
ENCODING:USASCII
CHARSET:1252

<OFX>
<BANKMSGSRSV1>
<STMTTRNRS>
<STMTRS>
<CURDEF>USD
<BANKACCTFROM>
<ACCTID>1234567890
<ACCTTYPE>CHECKING
</BANKACCTFROM>
<BANKTRANLIST>
<STMTTRN>
<TRNTYPE>DEBIT
<DTPOSTED>20260315000000.000[-5:EST]
<TRNAMT>-12.34
<FITID>CP1252-1
<NAME>TRADER JOE\x92S CAFE\x89
</STMTTRN>
</BANKTRANLIST>
</STMTRS>
</STMTTRNRS>
</BANKMSGSRSV1>
</OFX>
`;
  // Each char code below 256 maps 1:1 onto a CP-1252 byte.
  const bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i) & 0xff;
  return bytes;
}
