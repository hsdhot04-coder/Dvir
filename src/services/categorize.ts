/**
 * Bridge between the pure categorisation engine and the database.
 *
 * The engine in domain/categorize/engine.ts knows nothing about storage; this
 * module loads rules and merchant history, runs the engine, and writes results
 * back. Keeping the split means every interesting decision stays unit-testable
 * without a browser.
 */

import { db as defaultDb, type ExpenseDb } from '@/db/db';
import * as rulesRepo from '@/db/repositories/rules';
import {
  buildMerchantHistory,
  categorize,
  compileRules,
  type CategorizableDraft,
  type CategoryDecision,
  type CompiledRule,
  type MerchantHistory,
} from '@/domain/categorize/engine';
import type { Transaction, Uuid } from '@/domain/types';
import { now } from '@/lib/id';

export interface CategorizationContext {
  rules: CompiledRule[];
  history: MerchantHistory;
}

/** Load everything the engine needs. Do this once per import, not per row. */
export async function loadContext(database: ExpenseDb = defaultDb): Promise<CategorizationContext> {
  const [rules, transactions] = await Promise.all([
    rulesRepo.list(database),
    database.transactions.toArray(),
  ]);
  return {
    rules: compileRules(rules),
    history: buildMerchantHistory(transactions.filter((t) => !t.deletedAt)),
  };
}

/** One-off categorisation, used by the quick-add form's live suggestion. */
export async function categorizeDraft(
  draft: CategorizableDraft,
  database: ExpenseDb = defaultDb,
): Promise<CategoryDecision> {
  const ctx = await loadContext(database);
  return categorize(draft, ctx.rules, ctx.history);
}

/** Rules whose pattern failed to compile — surfaced in the Rules screen. */
export function invalidRules(ctx: CategorizationContext) {
  return ctx.rules.filter((r) => r.invalid);
}

export interface ReapplyResult {
  examined: number;
  changed: number;
  skippedUserAssigned: number;
}

/**
 * Re-run every rule over stored transactions.
 *
 * Rows whose category came from the user are never touched — that assignment is
 * permanently sticky, and silently overwriting it would destroy exactly the
 * corrections the user cared enough to make by hand.
 */
export async function reapplyRules(
  options: { merchantKey?: string } = {},
  database: ExpenseDb = defaultDb,
): Promise<ReapplyResult> {
  const ctx = await loadContext(database);
  const all = options.merchantKey
    ? await database.transactions.where('merchantKey').equals(options.merchantKey).toArray()
    : await database.transactions.toArray();

  const live = all.filter((t) => !t.deletedAt);
  const updates: Array<{ id: Uuid; changes: Partial<Transaction> }> = [];
  const matchCounts = new Map<Uuid, number>();
  let skipped = 0;

  for (const txn of live) {
    if (txn.categorySource === 'user') {
      skipped++;
      continue;
    }
    const decision = categorize(
      {
        descriptionRaw: txn.descriptionRaw,
        merchantKey: txn.merchantKey,
        amountMinor: txn.amountMinor,
        accountId: txn.accountId,
      },
      ctx.rules,
      ctx.history,
    );
    if (decision.ruleId) matchCounts.set(decision.ruleId, (matchCounts.get(decision.ruleId) ?? 0) + 1);
    if (decision.categoryId !== txn.categoryId || decision.source !== txn.categorySource) {
      updates.push({
        id: txn.id,
        changes: {
          categoryId: decision.categoryId,
          categorySource: decision.source,
          categoryRuleId: decision.ruleId,
          merchantName: decision.merchantName ?? txn.merchantName,
          updatedAt: now(),
        },
      });
    }
  }

  if (updates.length > 0) {
    await database.transaction('rw', database.transactions, async () => {
      for (const u of updates) await database.transactions.update(u.id, u.changes);
    });
  }
  await rulesRepo.recordMatches(matchCounts, database);

  return { examined: live.length, changed: updates.length, skippedUserAssigned: skipped };
}

/**
 * Apply a learned "always categorise X as Y" rule and optionally fix past rows.
 * Past rows the user categorised by hand are left alone.
 */
export async function learnAndApply(
  merchantKey: string,
  categoryId: Uuid,
  applyToPast: boolean,
  database: ExpenseDb = defaultDb,
): Promise<number> {
  await rulesRepo.learnMerchantRule(merchantKey, categoryId, database);
  if (!applyToPast) return 0;

  const rows = await database.transactions.where('merchantKey').equals(merchantKey).toArray();
  const targets = rows.filter((t) => !t.deletedAt && t.categorySource !== 'user' && t.categoryId !== categoryId);
  const timestamp = now();
  await database.transaction('rw', database.transactions, async () => {
    for (const t of targets) {
      await database.transactions.update(t.id, {
        categoryId,
        categorySource: 'rule',
        updatedAt: timestamp,
      });
    }
  });
  return targets.length;
}

/** How many past rows a "fix past too" action would change. */
export async function countPastForMerchant(
  merchantKey: string,
  categoryId: Uuid,
  database: ExpenseDb = defaultDb,
): Promise<number> {
  const rows = await database.transactions.where('merchantKey').equals(merchantKey).toArray();
  return rows.filter((t) => !t.deletedAt && t.categorySource !== 'user' && t.categoryId !== categoryId)
    .length;
}
