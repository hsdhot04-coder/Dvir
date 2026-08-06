/**
 * Starter rules.
 *
 * Deliberately conservative: these fire on normalised merchant keys the alias
 * table already canonicalises, so they are precise rather than broad. A wrong
 * auto-category is worse than none — it hides in a chart and quietly skews a
 * budget, whereas Uncategorized is visible and fixable.
 *
 * Category ids reference the seeded set in db/seed.ts.
 */

import { RULE_PRIORITY, TRANSFER_ID, type RuleMatchType, type Uuid } from '../types';

function seedId(n: number): Uuid {
  return `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
}

export const CATEGORY_IDS = {
  groceries: seedId(10),
  dining: seedId(11),
  coffee: seedId(12),
  fastFood: seedId(13),
  transport: seedId(20),
  gas: seedId(21),
  rideshare: seedId(22),
  housing: seedId(30),
  rent: seedId(31),
  utilities: seedId(32),
  internetPhone: seedId(33),
  shopping: seedId(40),
  subscriptions: seedId(45),
  health: seedId(50),
  entertainment: seedId(55),
  insurance: seedId(60),
  fees: seedId(65),
  personalCare: seedId(70),
  travel: seedId(75),
  gifts: seedId(80),
  income: seedId(90),
  paychecks: seedId(91),
  businessIncome: seedId(92),
  savings: seedId(95),
} as const;

export interface SeedRuleSpec {
  match: string;
  matchType: RuleMatchType;
  categoryId: Uuid;
  direction?: 'in' | 'out';
}

export const SEED_RULES: SeedRuleSpec[] = [
  // --- coffee ---
  ...['STARBUCKS', 'DUNKIN', 'BLUE BOTTLE COFFEE', 'PEETS COFFEE'].map((m) => ({
    match: m,
    matchType: 'merchant-exact' as const,
    categoryId: CATEGORY_IDS.coffee,
  })),

  // --- fast food ---
  ...[
    'MCDONALDS', 'CHICK-FIL-A', 'CHIPOTLE', 'SUBWAY', 'TACO BELL', 'WENDYS',
    'BURGER KING', 'PANERA', 'PANDA EXPRESS', 'DOMINOS', 'PIZZA HUT', 'PAPA JOHNS',
  ].map((m) => ({ match: m, matchType: 'merchant-exact' as const, categoryId: CATEGORY_IDS.fastFood })),

  // --- dining / delivery ---
  ...['DOORDASH', 'UBER EATS', 'GRUBHUB', 'POSTMATES'].map((m) => ({
    match: m,
    matchType: 'merchant-exact' as const,
    categoryId: CATEGORY_IDS.dining,
  })),

  // --- groceries ---
  ...[
    'KROGER', 'SAFEWAY', 'TRADER JOES', 'WHOLE FOODS', 'PUBLIX', 'ALDI', 'HEB',
    'WEGMANS', 'COSTCO', 'SAMS CLUB', 'INSTACART',
  ].map((m) => ({ match: m, matchType: 'merchant-exact' as const, categoryId: CATEGORY_IDS.groceries })),

  // --- fuel ---
  ...[
    'SHELL', 'EXXONMOBIL', 'CHEVRON', 'BP', 'CIRCLE K', 'SPEEDWAY', 'WAWA',
    '7-ELEVEN', 'COSTCO GAS',
  ].map((m) => ({ match: m, matchType: 'merchant-exact' as const, categoryId: CATEGORY_IDS.gas })),

  // --- rideshare ---
  ...['UBER', 'LYFT'].map((m) => ({
    match: m,
    matchType: 'merchant-exact' as const,
    categoryId: CATEGORY_IDS.rideshare,
  })),

  // --- subscriptions ---
  ...[
    'NETFLIX', 'SPOTIFY', 'HULU', 'DISNEY PLUS', 'HBO MAX', 'YOUTUBE', 'AUDIBLE',
    'PATREON', 'DROPBOX', 'ADOBE', 'MICROSOFT', 'OPENAI', 'ANTHROPIC', 'GITHUB',
    'APPLE', 'GOOGLE',
  ].map((m) => ({ match: m, matchType: 'merchant-exact' as const, categoryId: CATEGORY_IDS.subscriptions })),

  // --- entertainment ---
  ...['STEAM', 'PLAYSTATION', 'NINTENDO'].map((m) => ({
    match: m,
    matchType: 'merchant-exact' as const,
    categoryId: CATEGORY_IDS.entertainment,
  })),

  // --- telecom & utilities ---
  ...['VERIZON', 'T-MOBILE', 'AT&T', 'XFINITY', 'SPECTRUM'].map((m) => ({
    match: m,
    matchType: 'merchant-exact' as const,
    categoryId: CATEGORY_IDS.internetPhone,
  })),

  // --- insurance ---
  ...['GEICO', 'STATE FARM', 'PROGRESSIVE', 'USAA'].map((m) => ({
    match: m,
    matchType: 'merchant-exact' as const,
    categoryId: CATEGORY_IDS.insurance,
  })),

  // --- health & fitness ---
  ...['CVS', 'WALGREENS', 'RITE AID'].map((m) => ({
    match: m,
    matchType: 'merchant-exact' as const,
    categoryId: CATEGORY_IDS.health,
  })),
  ...['PLANET FITNESS', 'LA FITNESS', 'EQUINOX', 'PELOTON'].map((m) => ({
    match: m,
    matchType: 'merchant-exact' as const,
    categoryId: CATEGORY_IDS.health,
  })),

  // --- shopping ---
  ...['AMAZON', 'TARGET', 'WALMART', 'BEST BUY', 'ETSY', 'EBAY', 'IKEA', 'DOLLAR STORE'].map((m) => ({
    match: m,
    matchType: 'merchant-exact' as const,
    categoryId: CATEGORY_IDS.shopping,
  })),
  ...['HOME DEPOT', 'LOWES'].map((m) => ({
    match: m,
    matchType: 'merchant-exact' as const,
    categoryId: CATEGORY_IDS.shopping,
  })),

  // --- travel ---
  ...['DELTA', 'SOUTHWEST AIRLINES', 'AMERICAN AIRLINES', 'UNITED AIRLINES'].map((m) => ({
    match: m,
    matchType: 'merchant-exact' as const,
    categoryId: CATEGORY_IDS.travel,
  })),

  // --- fees ---
  { match: 'OVERDRAFT', matchType: 'contains', categoryId: CATEGORY_IDS.fees },
  { match: 'SERVICE CHARGE', matchType: 'contains', categoryId: CATEGORY_IDS.fees },
  { match: 'ATM FEE', matchType: 'contains', categoryId: CATEGORY_IDS.fees },
  { match: 'LATE FEE', matchType: 'contains', categoryId: CATEGORY_IDS.fees },
  { match: 'FOREIGN TRANSACTION FEE', matchType: 'contains', categoryId: CATEGORY_IDS.fees },

  // --- income ---
  // Point payroll at the Paychecks source so the cash-flow diagram separates it
  // from other income rather than lumping everything into one band.
  { match: 'DIRECT DEP', matchType: 'contains', categoryId: CATEGORY_IDS.paychecks, direction: 'in' },
  { match: 'PAYROLL', matchType: 'contains', categoryId: CATEGORY_IDS.paychecks, direction: 'in' },
  { match: 'DIRECT DEPOSIT', matchType: 'contains', categoryId: CATEGORY_IDS.paychecks, direction: 'in' },
  { match: 'STRIPE', matchType: 'contains', categoryId: CATEGORY_IDS.businessIncome, direction: 'in' },
  { match: 'INVOICE', matchType: 'contains', categoryId: CATEGORY_IDS.businessIncome, direction: 'in' },

  /*
   * Transfers.
   *
   * Load-bearing, not polish: a credit-card payment classified as spending
   * double-counts every purchase that card already recorded. Getting this wrong
   * inflates a monthly total by the entire card balance.
   */
  { match: 'TRANSFER TO', matchType: 'contains', categoryId: TRANSFER_ID },
  { match: 'TRANSFER FROM', matchType: 'contains', categoryId: TRANSFER_ID },
  { match: 'PAYMENT THANK YOU', matchType: 'contains', categoryId: TRANSFER_ID },
  { match: 'ONLINE PAYMENT', matchType: 'contains', categoryId: TRANSFER_ID },
  { match: 'CREDIT CARD PAYMENT', matchType: 'contains', categoryId: TRANSFER_ID },
  { match: 'CARDMEMBER SERV', matchType: 'contains', categoryId: TRANSFER_ID },
  { match: 'AUTOPAY', matchType: 'contains', categoryId: TRANSFER_ID },
  { match: 'VENMO', matchType: 'merchant-exact', categoryId: TRANSFER_ID },
  { match: 'ZELLE', matchType: 'merchant-exact', categoryId: TRANSFER_ID },
  { match: 'CASH APP', matchType: 'merchant-exact', categoryId: TRANSFER_ID },
];

export const SEED_RULE_PRIORITY = RULE_PRIORITY.seed;
