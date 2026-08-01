import { db as defaultDb, type ExpenseDb } from '../db';
import type { CategorizationRule, Uuid } from '@/domain/types';
import { RULE_PRIORITY } from '@/domain/types';
import { SEED_RULES } from '@/domain/categorize/seedRules';
import { normalizeMerchant } from '@/domain/merchant/normalize';
import { newId, now } from '@/lib/id';

export async function list(database: ExpenseDb = defaultDb): Promise<CategorizationRule[]> {
  const rows = await database.rules.toArray();
  return rows.sort((a, b) => a.priority - b.priority || b.value.length - a.value.length);
}

export async function get(id: Uuid, database: ExpenseDb = defaultDb) {
  return database.rules.get(id);
}

export interface NewRuleInput {
  matchType: CategorizationRule['matchType'];
  value: string;
  categoryId: Uuid;
  source?: CategorizationRule['source'];
  priority?: number;
  accountId?: Uuid;
  direction?: 'in' | 'out';
  amountMinMinor?: number;
  amountMaxMinor?: number;
  setMerchantName?: string;
}

/** Values are normalised at save time so matching stays a plain string compare. */
function normalizeValue(matchType: CategorizationRule['matchType'], value: string): string {
  if (matchType === 'regex') return value;
  if (matchType === 'merchant-exact') return normalizeMerchant(value);
  return value.toUpperCase().trim();
}

export async function create(
  input: NewRuleInput,
  database: ExpenseDb = defaultDb,
): Promise<CategorizationRule> {
  const timestamp = now();
  const source = input.source ?? 'user';
  const rule: CategorizationRule = {
    id: newId(),
    priority: input.priority ?? RULE_PRIORITY[source],
    matchType: input.matchType,
    value: normalizeValue(input.matchType, input.value),
    accountId: input.accountId,
    amountMinMinor: input.amountMinMinor,
    amountMaxMinor: input.amountMaxMinor,
    direction: input.direction,
    categoryId: input.categoryId,
    setMerchantName: input.setMerchantName,
    enabled: true,
    source,
    matchCount: 0,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
  await database.rules.add(rule);
  return rule;
}

/**
 * Record "always categorise this merchant as X".
 *
 * Updates an existing learned rule for the same merchant rather than stacking
 * duplicates, so repeatedly changing your mind leaves one rule, not five.
 */
export async function learnMerchantRule(
  merchantKey: string,
  categoryId: Uuid,
  database: ExpenseDb = defaultDb,
): Promise<CategorizationRule> {
  const key = normalizeMerchant(merchantKey);
  const existing = (await database.rules.toArray()).find(
    (r) => r.matchType === 'merchant-exact' && r.value === key && r.source === 'learned',
  );
  if (existing) {
    await database.rules.update(existing.id, { categoryId, enabled: true, updatedAt: now() });
    return { ...existing, categoryId, enabled: true };
  }
  return create(
    { matchType: 'merchant-exact', value: key, categoryId, source: 'learned' },
    database,
  );
}

export async function update(
  id: Uuid,
  changes: Partial<CategorizationRule>,
  database: ExpenseDb = defaultDb,
): Promise<void> {
  const patch = { ...changes, updatedAt: now() };
  if (changes.value !== undefined) {
    const current = await database.rules.get(id);
    const matchType = changes.matchType ?? current?.matchType ?? 'contains';
    patch.value = normalizeValue(matchType, changes.value);
  }
  await database.rules.update(id, patch);
}

export async function remove(id: Uuid, database: ExpenseDb = defaultDb): Promise<void> {
  await database.rules.delete(id);
}

export async function recordMatches(
  counts: Map<Uuid, number>,
  database: ExpenseDb = defaultDb,
): Promise<void> {
  if (counts.size === 0) return;
  const timestamp = now();
  await database.transaction('rw', database.rules, async () => {
    for (const [id, count] of counts) {
      const rule = await database.rules.get(id);
      if (!rule) continue;
      await database.rules.update(id, {
        matchCount: rule.matchCount + count,
        lastMatchedAt: timestamp,
      });
    }
  });
}

/** Install the starter rule set. Idempotent — skips if any seed rule exists. */
export async function ensureSeedRules(database: ExpenseDb = defaultDb): Promise<void> {
  const existing = await database.rules.where('enabled').equals(1).count().catch(() => 0);
  const anySeed = (await database.rules.toArray()).some((r) => r.source === 'seed');
  if (anySeed || existing > 0) return;

  const timestamp = now();
  const rules: CategorizationRule[] = SEED_RULES.map((spec) => ({
    id: newId(),
    priority: RULE_PRIORITY.seed,
    matchType: spec.matchType,
    value: normalizeValue(spec.matchType, spec.match),
    direction: spec.direction,
    categoryId: spec.categoryId,
    enabled: true,
    source: 'seed' as const,
    matchCount: 0,
    createdAt: timestamp,
    updatedAt: timestamp,
  }));
  await database.rules.bulkPut(rules);
}
