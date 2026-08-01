import { describe, it, expect } from 'vitest';
import { normalizeMerchant, displayMerchantName } from './normalize';

describe('normalizeMerchant', () => {
  it('handles empty input', () => {
    expect(normalizeMerchant('')).toBe('');
    expect(normalizeMerchant(null)).toBe('');
    expect(normalizeMerchant(undefined)).toBe('');
    expect(normalizeMerchant('   ')).toBe('');
  });

  it.each([
    // --- channel prefixes ---
    ['POS DEBIT STARBUCKS', 'STARBUCKS'],
    ['POS DEBIT VISA CHECKCARD 0312 STARBUCKS', 'STARBUCKS'],
    ['DEBIT CARD PURCHASE TARGET', 'TARGET'],
    ['CHECKCARD 0312 KROGER', 'KROGER'],
    ['ACH DEBIT VERIZON WIRELESS', 'VERIZON'],
    ['RECURRING PAYMENT NETFLIX COM', 'NETFLIX'],
    ['ELECTRONIC WITHDRAWAL SPECTRUM', 'SPECTRUM'],
    ['PREAUTHORIZED DEBIT GEICO', 'GEICO'],
    ['PURCHASE AUTHORIZED ON WHOLE FOODS', 'WHOLE FOODS'],

    // --- aggregator prefixes keep the sub-merchant ---
    ['SQ *BLUE BOTTLE COFF', 'BLUE BOTTLE COFFEE'],
    ['SQ*BLUE BOTTLE COFF', 'BLUE BOTTLE COFFEE'],
    ['TST* CHIPOTLE 1842', 'CHIPOTLE'],
    ['TST*CHIPOTLE', 'CHIPOTLE'],
    ['PAYPAL *STEAM GAMES', 'STEAM'],
    ['PY *SOME LOCAL SHOP', 'SOME LOCAL SHOP'],

    // --- trailing noise ---
    ['STARBUCKS #1234', 'STARBUCKS'],
    ['MCDONALDS F12345', 'MCDONALDS'],
    ['SHELL OIL 574412300', 'SHELL'],
    ['TARGET T-1842 DENVER CO', 'TARGET'],
    ['CHIPOTLE DENVER CO 80202', 'CHIPOTLE'],
    ['WHOLEFDS RMV 10259 AUSTIN TX', 'WHOLE FOODS'],
    ['SOME SHOP 303-555-1234', 'SOME SHOP'],
    ['LOCAL CAFE XXXX1234', 'LOCAL CAFE'],
    ['LOCAL CAFE ***4321', 'LOCAL CAFE'],
    ['LOCAL CAFE 03/12', 'LOCAL CAFE'],
    ['ACME SUPPLY INC', 'ACME SUPPLY'],

    // --- alias table ---
    ['WAL-MART SUPERCENTER #123', 'WALMART'],
    ['WM SUPERCENTER 4412', 'WALMART'],
    ['AMZN Mktp US*2K4LM9RT3', 'AMAZON'],
    ['AMAZON.COM*RT4XY9 AMZN.COM/BILL WA', 'AMAZON'],
    ['CHICK-FIL-A #02245', 'CHICK-FIL-A'],
    ['T-MOBILE PCS SVC', 'T-MOBILE'],
    ['7-ELEVEN 32011', '7-ELEVEN'],
    ['NAVY FEDERAL CU DIRECT DEP', 'NAVY FEDERAL'],
    ['DISNEY PLUS', 'DISNEY PLUS'],
    ['APPLE.COM/BILL', 'APPLE'],
    ['ITUNES.COM/BILL', 'APPLE'],

    // --- diacritics and punctuation ---
    ['Café Résumé', 'CAFE RESUME'],
    ['A&W RESTAURANT', 'A W RESTAURANT'],
    ["TRADER JOE'S #445", 'TRADER JOES'],

    // --- combined worst case ---
    [
      'POS DEBIT VISA CHECKCARD 0312 SQ *BLUE BOTTLE COFF SAN FRANCISCO CA',
      'BLUE BOTTLE COFFEE',
    ],
  ])('normalizes %s -> %s', (input, expected) => {
    expect(normalizeMerchant(input)).toBe(expected);
  });

  it('is idempotent — normalizing a key again yields the same key', () => {
    const inputs = [
      'POS DEBIT VISA CHECKCARD 0312 SQ *BLUE BOTTLE COFF SAN FRANCISCO CA',
      'TST* CHIPOTLE 1842 DENVER CO',
      'AMZN Mktp US*2K4LM9RT3',
      'NETFLIX.COM 866-579-7172 CA',
    ];
    for (const input of inputs) {
      const once = normalizeMerchant(input);
      expect(normalizeMerchant(once)).toBe(once);
    }
  });

  it('never strips a description down to nothing', () => {
    // A key made only of digits is still more useful than an empty one, which
    // would collapse every such transaction into a single bogus merchant group.
    expect(normalizeMerchant('12345')).not.toBe('');
    expect(normalizeMerchant('CO')).not.toBe('');
  });

  it('does not mistake a non-state two-letter suffix for a location', () => {
    expect(normalizeMerchant('CINEMA AMC')).toBe('CINEMA AMC');
    expect(normalizeMerchant('CINEMA CA')).toBe('CINEMA');
  });

  it('caps key length', () => {
    const long = 'A'.repeat(200);
    expect(normalizeMerchant(long).length).toBeLessThanOrEqual(60);
  });

  it('collapses variants of the same merchant to one key', () => {
    // This is the property recurrence detection depends on.
    const variants = [
      'NETFLIX.COM',
      'NETFLIX COM 866-579-7172 CA',
      'RECURRING PAYMENT NETFLIX',
      'POS DEBIT NETFLIX.COM CA',
    ];
    const keys = new Set(variants.map(normalizeMerchant));
    expect(keys.size).toBe(1);
    expect([...keys][0]).toBe('NETFLIX');
  });
});

describe('displayMerchantName', () => {
  it('title-cases a key', () => {
    expect(displayMerchantName('BLUE BOTTLE COFFEE')).toBe('Blue Bottle Coffee');
    expect(displayMerchantName('AMAZON')).toBe('Amazon');
    expect(displayMerchantName('')).toBe('');
  });
});
