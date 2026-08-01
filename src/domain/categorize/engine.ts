/**
 * Rule-based categorisation. Pure: takes rules and history, returns a decision.
 *
 * Resolution order, first match wins:
 *   1. Rules, by priority ascending, then by literal length descending so a more
 *      specific pattern beats a broader one at the same priority.
 *   2. Merchant history — what the user has categorised this merchant as before.
 *   3. Uncategorized.
 *
 * A category assigned with source 'user' is never revisited by this engine; the
 * callers are responsible for skipping those rows, and every bulk operation does.
 */

import type { CategorizationRule, CategorySource, Minor, Uuid } from '../types';
import { UNCATEGORIZED_ID } from '../types';

export interface CategorizableDraft {
  descriptionRaw: string;
  merchantKey: string;
  amountMinor: Minor;
  accountId?: Uuid;
}

export interface CategoryDecision {
  categoryId: Uuid;
  source: CategorySource;
  ruleId?: Uuid;
  merchantName?: string;
}

/** What the user has historically chosen for a merchant. */
export interface MerchantHistoryEntry {
  categoryId: Uuid;
  /** How many of this merchant's transactions carry that category. */
  count: number;
  /** Total user-categorised transactions for the merchant. */
  total: number;
}

export type MerchantHistory = Map<string, MerchantHistoryEntry>;

/** Share of a merchant's history that must agree before history is trusted. */
const HISTORY_CONFIDENCE = 0.7;
const HISTORY_MIN_SAMPLES = 2;

export interface CompiledRule {
  rule: CategorizationRule;
  regex?: RegExp;
  /** Set when the pattern could not be compiled — surfaced in the Rules screen. */
  invalid?: string;
}

/**
 * Compile and order rules once, then reuse across a whole import.
 *
 * An invalid user-authored regex is disabled here rather than thrown at match
 * time — a bad pattern must not abort a 5,000-row import halfway through.
 */
export function compileRules(rules: readonly CategorizationRule[]): CompiledRule[] {
  const enabled = rules.filter((r) => r.enabled);
  const compiled: CompiledRule[] = enabled.map((rule) => {
    if (rule.matchType !== 'regex') return { rule };
    try {
      return { rule, regex: new RegExp(rule.value, 'i') };
    } catch (e) {
      return { rule, invalid: e instanceof Error ? e.message : 'Invalid pattern' };
    }
  });

  return compiled.sort((a, b) => {
    if (a.rule.priority !== b.rule.priority) return a.rule.priority - b.rule.priority;
    return b.rule.value.length - a.rule.value.length;
  });
}

function constraintsHold(rule: CategorizationRule, draft: CategorizableDraft): boolean {
  if (rule.accountId && rule.accountId !== draft.accountId) return false;
  if (rule.direction === 'in' && draft.amountMinor <= 0) return false;
  if (rule.direction === 'out' && draft.amountMinor >= 0) return false;
  if (rule.amountMinMinor !== undefined && draft.amountMinor < rule.amountMinMinor) return false;
  if (rule.amountMaxMinor !== undefined && draft.amountMinor > rule.amountMaxMinor) return false;
  return true;
}

function patternMatches(compiled: CompiledRule, draft: CategorizableDraft, haystack: string): boolean {
  const { rule } = compiled;
  switch (rule.matchType) {
    case 'merchant-exact':
      return draft.merchantKey === rule.value;
    case 'contains':
      return haystack.includes(rule.value);
    case 'starts-with':
      return haystack.startsWith(rule.value);
    case 'regex':
      return compiled.regex ? compiled.regex.test(draft.descriptionRaw) : false;
    default:
      return false;
  }
}

export function categorize(
  draft: CategorizableDraft,
  rules: readonly CompiledRule[],
  history?: MerchantHistory,
): CategoryDecision {
  const haystack = `${draft.merchantKey} ${draft.descriptionRaw.toUpperCase()}`;

  for (const compiled of rules) {
    if (compiled.invalid) continue;
    if (!constraintsHold(compiled.rule, draft)) continue;
    if (!patternMatches(compiled, draft, haystack)) continue;
    return {
      categoryId: compiled.rule.categoryId,
      source: 'rule',
      ruleId: compiled.rule.id,
      merchantName: compiled.rule.setMerchantName,
    };
  }

  if (history && draft.merchantKey) {
    const entry = history.get(draft.merchantKey);
    if (entry && entry.total >= HISTORY_MIN_SAMPLES && entry.count / entry.total >= HISTORY_CONFIDENCE) {
      return { categoryId: entry.categoryId, source: 'merchant-history' };
    }
  }

  return { categoryId: UNCATEGORIZED_ID, source: 'default' };
}

/**
 * Build the merchant-history index from transactions the user has explicitly
 * categorised. Rule-assigned rows are excluded on purpose — otherwise a rule's
 * output would feed back in as evidence for itself.
 */
export function buildMerchantHistory(
  transactions: readonly { merchantKey: string; categoryId: Uuid; categorySource: CategorySource }[],
): MerchantHistory {
  const tally = new Map<string, Map<Uuid, number>>();
  for (const t of transactions) {
    if (t.categorySource !== 'user' || !t.merchantKey) continue;
    let byCategory = tally.get(t.merchantKey);
    if (!byCategory) {
      byCategory = new Map();
      tally.set(t.merchantKey, byCategory);
    }
    byCategory.set(t.categoryId, (byCategory.get(t.categoryId) ?? 0) + 1);
  }

  const out: MerchantHistory = new Map();
  for (const [merchantKey, byCategory] of tally) {
    let bestId: Uuid | undefined;
    let bestCount = 0;
    let total = 0;
    for (const [categoryId, count] of byCategory) {
      total += count;
      if (count > bestCount) {
        bestCount = count;
        bestId = categoryId;
      }
    }
    if (bestId) out.set(merchantKey, { categoryId: bestId, count: bestCount, total });
  }
  return out;
}
