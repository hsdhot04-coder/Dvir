import type { Account, CategorizationRule, Category, Settings } from '@/domain/types';
import { RULE_PRIORITY, TRANSFER_ID, UNCATEGORIZED_ID, DEFAULT_RECURRING_SETTINGS } from '@/domain/types';
import { SEED_RULES } from '@/domain/categorize/seedRules';
import { normalizeMerchant } from '@/domain/merchant/normalize';
import { SCHEMA_VERSION, type ExpenseDb, db as defaultDb } from './db';
import { newId, now } from '@/lib/id';

/**
 * Seeded categories use stable, well-known ids so that rules, budgets and
 * exports stay valid when the same backup is restored on another device.
 * The ids are deterministic UUIDv4-shaped strings, not random.
 */
function seedId(n: number): string {
  return `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
}

interface SeedCategory {
  id: string;
  name: string;
  kind: Category['kind'];
  color: string;
  icon: string;
  children?: Array<{ id: string; name: string; icon?: string }>;
}

export const SEED_CATEGORIES: SeedCategory[] = [
  {
    id: UNCATEGORIZED_ID,
    name: 'Uncategorized',
    kind: 'expense',
    color: '#94a3b8',
    icon: 'CircleHelp',
  },
  { id: TRANSFER_ID, name: 'Transfer', kind: 'transfer', color: '#64748b', icon: 'ArrowLeftRight' },
  {
    id: seedId(10),
    name: 'Groceries',
    kind: 'expense',
    color: '#22c55e',
    icon: 'ShoppingCart',
  },
  {
    id: seedId(11),
    name: 'Dining',
    kind: 'expense',
    color: '#f97316',
    icon: 'UtensilsCrossed',
    children: [
      { id: seedId(12), name: 'Coffee' },
      { id: seedId(13), name: 'Fast Food' },
    ],
  },
  {
    id: seedId(20),
    name: 'Transport',
    kind: 'expense',
    color: '#3b82f6',
    icon: 'Car',
    children: [
      { id: seedId(21), name: 'Gas' },
      { id: seedId(22), name: 'Rideshare' },
      { id: seedId(23), name: 'Parking & Tolls' },
    ],
  },
  {
    id: seedId(30),
    name: 'Housing',
    kind: 'expense',
    color: '#8b5cf6',
    icon: 'House',
    children: [
      { id: seedId(31), name: 'Rent / Mortgage' },
      { id: seedId(32), name: 'Utilities' },
      { id: seedId(33), name: 'Internet & Phone' },
    ],
  },
  { id: seedId(40), name: 'Shopping', kind: 'expense', color: '#ec4899', icon: 'ShoppingBag' },
  { id: seedId(45), name: 'Subscriptions', kind: 'expense', color: '#06b6d4', icon: 'Repeat' },
  { id: seedId(50), name: 'Health', kind: 'expense', color: '#ef4444', icon: 'HeartPulse' },
  { id: seedId(55), name: 'Entertainment', kind: 'expense', color: '#a855f7', icon: 'Clapperboard' },
  { id: seedId(60), name: 'Insurance', kind: 'expense', color: '#0ea5e9', icon: 'ShieldCheck' },
  { id: seedId(65), name: 'Fees & Charges', kind: 'expense', color: '#f43f5e', icon: 'Receipt' },
  { id: seedId(70), name: 'Personal Care', kind: 'expense', color: '#d946ef', icon: 'Sparkles' },
  { id: seedId(75), name: 'Travel', kind: 'expense', color: '#14b8a6', icon: 'Plane' },
  { id: seedId(80), name: 'Gifts & Donations', kind: 'expense', color: '#fb7185', icon: 'Gift' },
  {
    id: seedId(90),
    name: 'Income',
    kind: 'income',
    color: '#16a34a',
    icon: 'Banknote',
    /*
     * Income sources. The cash-flow diagram's left column is one band per
     * source, so a single "Income" category collapses it to a single bar and
     * the chart says nothing. The parent keeps id 90 and is never repurposed —
     * the seeded rules and every existing user's transactions point at it.
     */
    children: [
      { id: seedId(91), name: 'Paychecks', icon: 'Wallet' },
      { id: seedId(92), name: 'Business & Freelance', icon: 'Briefcase' },
      { id: seedId(93), name: 'Interest & Dividends', icon: 'Landmark' },
      { id: seedId(94), name: 'Other Income', icon: 'CirclePlus' },
    ],
  },
  { id: seedId(95), name: 'Savings', kind: 'expense', color: '#0891b2', icon: 'PiggyBank' },
];

/** Income source ids, referenced by the seeded rules and the split prompt. */
export const INCOME_PARENT_ID = seedId(90);
export const INCOME_SOURCE_IDS = [seedId(91), seedId(92), seedId(93), seedId(94)] as const;

export function buildSeedCategories(timestamp = now()): Category[] {
  const out: Category[] = [];
  let order = 0;
  for (const c of SEED_CATEGORIES) {
    out.push({
      id: c.id,
      name: c.name,
      kind: c.kind,
      color: c.color,
      icon: c.icon,
      sortOrder: order++,
      isSystem: true,
      archived: false,
      createdAt: timestamp,
      updatedAt: timestamp,
    });
    for (const child of c.children ?? []) {
      out.push({
        id: child.id,
        name: child.name,
        parentId: c.id,
        kind: c.kind,
        color: c.color,
        icon: child.icon ?? c.icon,
        sortOrder: order++,
        isSystem: true,
        archived: false,
        createdAt: timestamp,
        updatedAt: timestamp,
      });
    }
  }
  return out;
}

export function buildDefaultSettings(timestamp = now()): Settings {
  return {
    id: 'singleton',
    schemaVersion: SCHEMA_VERSION,
    currency: 'USD',
    locale: 'en-US',
    weekStartsOn: 0,
    theme: 'system',
    budgetWarnThreshold: 0.8,
    recurring: { ...DEFAULT_RECURRING_SETTINGS },
    exportReminderDays: 30,
    onboardingComplete: false,
    updatedAt: timestamp,
  };
}

export function buildDefaultAccount(timestamp = now()): Account {
  return {
    id: newId(),
    name: 'Cash & Everyday',
    type: 'checking',
    currency: 'USD',
    archived: false,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}

/**
 * Idempotent bootstrap. Safe to call on every app start: it only fills in what
 * is missing, so a restored backup is never overwritten.
 */
export function buildSeedRules(timestamp = now()): CategorizationRule[] {
  return SEED_RULES.map((spec) => ({
    id: newId(),
    priority: RULE_PRIORITY.seed,
    matchType: spec.matchType,
    value:
      spec.matchType === 'merchant-exact'
        ? normalizeMerchant(spec.match)
        : spec.match.toUpperCase().trim(),
    direction: spec.direction,
    categoryId: spec.categoryId,
    enabled: true,
    source: 'seed' as const,
    matchCount: 0,
    createdAt: timestamp,
    updatedAt: timestamp,
  }));
}

export async function ensureSeeded(database: ExpenseDb = defaultDb): Promise<void> {
  const timestamp = now();

  await database.transaction(
    'rw',
    database.categories,
    database.settings,
    database.accounts,
    database.rules,
    async () => {
    const categoryCount = await database.categories.count();
    if (categoryCount === 0) {
      await database.categories.bulkPut(buildSeedCategories(timestamp));
    } else {
      // Even on a populated DB the two reserved categories must exist — rules
      // and every uncategorized transaction point at them.
      const reserved = await database.categories.bulkGet([UNCATEGORIZED_ID, TRANSFER_ID]);
      const missing = buildSeedCategories(timestamp).filter(
        (c) =>
          (c.id === UNCATEGORIZED_ID && !reserved[0]) || (c.id === TRANSFER_ID && !reserved[1]),
      );
      if (missing.length > 0) await database.categories.bulkPut(missing);
    }

    const settings = await database.settings.get('singleton');
    if (!settings) {
      await database.settings.put(buildDefaultSettings(timestamp));
    }

    /*
     * Starter rules ship enabled from the first boot rather than sitting behind
     * a button in Settings.
     *
     * Without them everything lands in Uncategorized — including income — and
     * because an inflow in an expense category reads as a refund, a month's
     * paycheque would silently cancel out that month's spending in the category
     * breakdown. Categorisation is not a nice-to-have here; the numbers depend
     * on income being recognised as income.
     */
    const ruleCount = await database.rules.count();
    if (ruleCount === 0) {
      await database.rules.bulkPut(buildSeedRules(timestamp));
    }

    const accountCount = await database.accounts.count();
    if (accountCount === 0) {
      const account = buildDefaultAccount(timestamp);
      await database.accounts.put(account);
      const current = await database.settings.get('singleton');
      if (current && !current.defaultAccountId) {
        await database.settings.put({ ...current, defaultAccountId: account.id });
      }
    }
    },
  );
}
