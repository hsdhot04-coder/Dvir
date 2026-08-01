/**
 * Merchant normalisation.
 *
 * Bank descriptions are noisy in consistent ways:
 *   "POS DEBIT VISA CHECKCARD 0312 SQ *BLUE BOTTLE COFF SAN FRANCISCO CA"
 *   "AMZN Mktp US*2K4LM9RT3   AMZN.COM/BILL WA"
 *   "TST* CHIPOTLE 1842        DENVER      CO"
 * All three should collapse to a stable key, because that key is what rules
 * match on, what recurrence groups by, and what the "always categorize X as Y"
 * learning writes into a rule. If normalisation is unstable, every one of those
 * silently degrades.
 *
 * The function is deterministic and versioned: bumping MERCHANT_NORM_VERSION
 * signals that stored keys need recomputing via a background migration job.
 */

import { MERCHANT_ALIASES } from './aliases';

export const MERCHANT_NORM_VERSION = 1;

/** Transaction-channel noise that appears at the start of a description. */
const CHANNEL_PREFIXES = [
  'POS DEBIT VISA CHECKCARD',
  'POS DEBIT VISA CHECK CARD',
  'DEBIT CARD PURCHASE',
  'CHECKCARD PURCHASE',
  'POS PURCHASE',
  'POS DEBIT',
  'POS CREDIT',
  'POS WITHDRAWAL',
  'PREAUTHORIZED DEBIT',
  'PREAUTHORIZED CREDIT',
  'PREAUTHORIZED',
  'RECURRING PAYMENT',
  'RECURRING DEBIT CARD',
  'ELECTRONIC WITHDRAWAL',
  'ELECTRONIC DEPOSIT',
  'ELECTRONIC PAYMENT',
  'ACH WITHDRAWAL',
  'ACH DEPOSIT',
  'ACH DEBIT',
  'ACH CREDIT',
  'CHECKCARD',
  'CHECK CARD',
  'DEBIT CARD',
  'CREDIT CARD',
  'DEBIT PURCHASE',
  'WEB PMT',
  'WEB PAYMENT',
  'ONLINE PMT',
  'BILL PAY',
  'BILLPAY',
  'EXTERNAL WITHDRAWAL',
  'EXTERNAL DEPOSIT',
  'ELECTRONIC',
  'PURCHASE AUTHORIZED ON',
  'PURCHASE AUTHORIZED',
  'PURCHASE',
  'WITHDRAWAL',
  'DEPOSIT',
  'VISA',
  'MASTERCARD',
  'MC',
  'PAYMENT TO',
  'PAYMENT FROM',
];

/**
 * Payment aggregators that prefix the real merchant. The sub-merchant is what
 * the user recognises, so the prefix is dropped and the rest kept.
 */
const AGGREGATOR_PREFIXES = ['SQ', 'TST', 'PY', 'SP', 'PAYPAL', 'IC', 'EB', 'DD', 'WL', 'CKO'];

/** Trailing location/reference noise, stripped iteratively from the end. */
const TRAILING_PATTERNS: RegExp[] = [
  // Punctuation is reduced to spaces before this runs, so a "03/12" date
  // arrives here as "03 12".
  /\s+\d{2} \d{2}( \d{2,4})?$/, // embedded dates
  /\s+\d{3}[- ]?\d{3}[- ]?\d{4}$/, // phone numbers
  /\s+X{2,}\d{2,6}$/, // masked card: "XXXX1234"
  /\s+\*+\d{2,6}$/, // masked card: "***1234"
  /\s+#\s?\d{1,6}$/, // store numbers: "#1842"
  /\s+[A-Z]{2}\s+\d{5}(-\d{4})?$/, // state + zip
  /\s+\d{5}(-\d{4})?$/, // bare zip
  /\s+(US|USA|U S A)$/,
  /\s+[A-Z]{2}$/, // trailing state code
  /\s+\d{3,10}$/, // trailing reference numbers
  /\s+(INC|LLC|LTD|CO|CORP)$/,
];

/** US state codes, so a trailing "CO" is only stripped when it really is one. */
const STATE_CODES = new Set([
  'AL','AK','AZ','AR','CA','CO','CT','DE','FL','GA','HI','ID','IL','IN','IA','KS','KY','LA','ME',
  'MD','MA','MI','MN','MS','MO','MT','NE','NV','NH','NJ','NM','NY','NC','ND','OH','OK','OR','PA',
  'RI','SC','SD','TN','TX','UT','VT','VA','WA','WV','WI','WY','DC','PR','VI','GU','AE','AP','AA',
]);

const MAX_KEY_LENGTH = 60;

/**
 * Collapse a raw bank description to a stable merchant key.
 * Uppercase, alphanumeric, single-spaced. Empty input yields ''.
 */
export function normalizeMerchant(raw: string | null | undefined): string {
  if (!raw) return '';

  // 1. Uppercase, strip diacritics, reduce punctuation to spaces.
  //    The '*' is preserved for one more step so aggregator prefixes like
  //    "SQ *BLUE BOTTLE" can be recognised before it is discarded.
  let s = raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '') // combining diacritics
    .toUpperCase()
    .replace(/[^A-Z0-9*]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (s === '') return '';

  // 2. Strip channel prefixes, repeatedly — real descriptions stack them
  //    ("POS DEBIT VISA CHECKCARD ...").
  s = stripChannel(s);

  // 3. Drop aggregator prefixes, keeping the sub-merchant.
  s = stripAggregator(s);

  // 4. Now that '*' has done its job, treat it as a separator.
  s = s.replace(/\*/g, ' ').replace(/\s+/g, ' ').trim();

  // 5. A second channel-prefix pass: some descriptions put the channel *after*
  //    the aggregator marker.
  s = stripChannel(s);

  // 6. Strip trailing location and reference noise, repeatedly.
  s = stripTrailing(s);

  s = s.replace(/\s+/g, ' ').trim();
  if (s === '') return '';

  // 7. Alias table has the final word — it maps known-messy keys to canonical names.
  s = applyAliases(s);

  return s.slice(0, MAX_KEY_LENGTH).trim();
}

/**
 * Strip channel prefixes, then the terminal/date token they leave behind.
 *
 * "CHECKCARD 0312 KROGER" carries a swipe date as a bare 3-6 digit run right
 * after the channel marker. That token is only dropped when a channel prefix
 * was actually removed — a leading digit run is otherwise part of the merchant
 * name ("76 GAS", "7 ELEVEN").
 */
function stripChannel(input: string): string {
  let s = input;
  let removedAny = false;
  let changed = true;
  let guard = 0;

  while (changed && guard++ < 8) {
    changed = false;
    for (const p of CHANNEL_PREFIXES) {
      if (s === p) return '';
      if (s.startsWith(p + ' ')) {
        s = s.slice(p.length + 1).trim();
        changed = true;
        removedAny = true;
        break;
      }
    }
    if (!changed && removedAny) {
      const withoutToken = s.replace(/^\d{3,6}\s+/, '');
      if (withoutToken !== s && withoutToken !== '') {
        s = withoutToken;
        changed = true;
      }
    }
  }
  return s;
}

function stripAggregator(input: string): string {
  // "SQ *BLUE BOTTLE" / "SQ*BLUE BOTTLE" / "TST* CHIPOTLE" / "PAYPAL *STEAM"
  for (const prefix of AGGREGATOR_PREFIXES) {
    const withStar = new RegExp(`^${prefix}\\s*\\*+\\s*`);
    if (withStar.test(input)) return input.replace(withStar, '').trim();
  }
  // "PAYPAL STEAM GAMES" — only for the multi-character aggregators, since a
  // bare two-letter token is too likely to be part of a real name.
  for (const prefix of ['PAYPAL', 'SQUARE', 'TOAST']) {
    if (input.startsWith(prefix + ' ')) return input.slice(prefix.length + 1).trim();
  }
  return input;
}

function stripTrailing(input: string): string {
  let s = input;
  let changed = true;
  let guard = 0;
  while (changed && guard++ < 10) {
    changed = false;
    for (const re of TRAILING_PATTERNS) {
      const match = re.exec(s);
      if (!match) continue;

      // A bare two-letter suffix is only noise when it is an actual state code,
      // otherwise "PANDA EXPRESS CA" and "AMC" get mangled differently.
      if (re.source === '\\s+[A-Z]{2}$') {
        const token = match[0].trim();
        if (!STATE_CODES.has(token)) continue;
      }

      const next = s.slice(0, match.index).trim();
      // Never strip the whole thing away — a description that is only a store
      // number is still more useful than an empty key.
      if (next === '') continue;
      s = next;
      changed = true;
    }
  }
  return s;
}

function applyAliases(input: string): string {
  for (const [pattern, canonical] of MERCHANT_ALIASES) {
    if (typeof pattern === 'string') {
      if (input === pattern || input.startsWith(pattern + ' ')) return canonical;
    } else if (pattern.test(input)) {
      return canonical;
    }
  }
  return input;
}

/** Title-case a merchant key for display: "BLUE BOTTLE COFFEE" -> "Blue Bottle Coffee". */
export function displayMerchantName(key: string): string {
  if (!key) return '';
  return key
    .toLowerCase()
    .split(' ')
    .map((w) => (w.length === 0 ? w : w[0]!.toUpperCase() + w.slice(1)))
    .join(' ');
}
