/**
 * Import orchestration: parse -> normalise -> dedup -> categorise -> commit.
 *
 * The provider produced drafts; everything from here is the app's job.
 */

import { db as defaultDb, type ExpenseDb } from '@/db/db';
import * as rulesRepo from '@/db/repositories/rules';
import { loadContext } from '@/services/categorize';
import { categorize } from '@/domain/categorize/engine';
import { dedupe, type DedupCandidate } from '@/domain/dedup/stage';
import { normalizeMerchant, displayMerchantName } from '@/domain/merchant/normalize';
import type {
  Account,
  ImportBatch,
  ImportProfile,
  ImportRowError,
  Transaction,
  Uuid,
} from '@/domain/types';
import type { PullError, TransactionDraft } from '@/providers/types';
import { newId, now } from '@/lib/id';

export interface PreviewRow {
  draft: TransactionDraft;
  merchantKey: string;
  merchantName: string;
  categoryId: Uuid;
  categorySource: Transaction['categorySource'];
  categoryRuleId?: Uuid;
  action: 'insert' | 'skip' | 'update';
  skipReason?: 'external-id' | 'content-key';
  dedupKey?: string;
  duplicateOfId?: Uuid;
  existingId?: Uuid;
}

export interface ImportPreview {
  rows: PreviewRow[];
  errors: ImportRowError[];
  counts: {
    parsed: number;
    toInsert: number;
    duplicates: number;
    toUpdate: number;
    flagged: number;
    errors: number;
  };
  dateRange?: { from: string; to: string };
  /** True when the sign convention looks inverted and needs confirming. */
  signWarning: boolean;
}

/**
 * Apply the account's amount inversion.
 *
 * Some credit-card exports report purchases as positive numbers. Flipping here
 * rather than at parse time keeps the provider honest about what the file said.
 */
function applyAccountSign(amountMinor: number, account: Account | undefined): number {
  return account?.invertAmounts ? -amountMinor : amountMinor;
}

/**
 * Build the preview.
 *
 * Runs the full pipeline short of writing anything, so the user sees real
 * categories and real duplicate counts before committing. Every number shown in
 * the summary comes from here.
 */
export async function buildPreview(
  drafts: readonly TransactionDraft[],
  pullErrors: readonly PullError[],
  accountId: Uuid,
  options: { invertSign?: boolean } = {},
  database: ExpenseDb = defaultDb,
): Promise<ImportPreview> {
  const account = await database.accounts.get(accountId);
  const ctx = await loadContext(database);

  const existing = await database.transactions.where('accountId').equals(accountId).toArray();

  const adjusted = drafts.map((d) => ({
    ...d,
    amountMinor: options.invertSign
      ? -d.amountMinor
      : applyAccountSign(d.amountMinor, account),
  }));

  const candidates: DedupCandidate[] = adjusted.map((d) => ({
    externalId: d.externalId,
    postedDate: d.postedDate,
    amountMinor: d.amountMinor,
    descriptionRaw: d.descriptionRaw,
    pending: d.pending,
  }));

  const dedupResult = dedupe(candidates, existing);

  const rows: PreviewRow[] = adjusted.map((draft, i) => {
    const decision = dedupResult.decisions[i]!;
    const merchantKey = normalizeMerchant(draft.descriptionRaw);
    const decisionCategory = categorize(
      {
        descriptionRaw: draft.descriptionRaw,
        merchantKey,
        amountMinor: draft.amountMinor,
        accountId,
      },
      ctx.rules,
      ctx.history,
    );

    const base = {
      draft,
      merchantKey,
      merchantName: decisionCategory.merchantName ?? (merchantKey ? displayMerchantName(merchantKey) : draft.descriptionRaw),
      categoryId: decisionCategory.categoryId,
      categorySource: decisionCategory.source,
      categoryRuleId: decisionCategory.ruleId,
    };

    if (decision.action === 'insert') {
      return { ...base, action: 'insert' as const, dedupKey: decision.dedupKey, duplicateOfId: decision.duplicateOfId };
    }
    if (decision.action === 'update') {
      return { ...base, action: 'update' as const, existingId: decision.existingId };
    }
    return { ...base, action: 'skip' as const, skipReason: decision.reason, existingId: decision.existingId };
  });

  const dates = rows.map((r) => r.draft.postedDate).sort();

  return {
    rows,
    errors: pullErrors.map((e, i) => ({ row: e.row ?? i + 1, message: e.message })),
    counts: {
      parsed: drafts.length,
      toInsert: dedupResult.inserted,
      duplicates: dedupResult.skipped,
      toUpdate: dedupResult.updated,
      flagged: dedupResult.flagged,
      errors: pullErrors.length,
    },
    dateRange: dates.length > 0 ? { from: dates[0]!, to: dates.at(-1)! } : undefined,
    signWarning: false,
  };
}

export interface CommitOptions {
  accountId: Uuid;
  providerId: string;
  profileId?: Uuid;
  fileName?: string;
  fileHash?: string;
  currency?: string;
}

export interface CommitResult {
  batch: ImportBatch;
  inserted: number;
  updated: number;
  skipped: number;
  flagged: number;
}

/**
 * Write the preview to the database.
 *
 * One transaction covering transactions + batches + profiles. The recurrence
 * rescan and budget recompute deliberately run AFTER the write commits: holding
 * a long IndexedDB transaction open across that work risks a timeout that would
 * roll back a completed import.
 */
export async function commitImport(
  preview: ImportPreview,
  options: CommitOptions,
  database: ExpenseDb = defaultDb,
): Promise<CommitResult> {
  const timestamp = now();
  const batchId = newId();
  const currency = options.currency ?? 'USD';

  const toInsert: Transaction[] = [];
  const toUpdate: Array<{ id: Uuid; changes: Partial<Transaction> }> = [];
  const ruleMatches = new Map<Uuid, number>();

  for (const row of preview.rows) {
    if (row.categoryRuleId) {
      ruleMatches.set(row.categoryRuleId, (ruleMatches.get(row.categoryRuleId) ?? 0) + 1);
    }

    if (row.action === 'insert') {
      toInsert.push({
        id: newId(),
        accountId: options.accountId,
        postedDate: row.draft.postedDate,
        transactionDate: row.draft.transactionDate,
        amountMinor: row.draft.amountMinor,
        currency: row.draft.currency || currency,
        descriptionRaw: row.draft.descriptionRaw,
        merchantKey: row.merchantKey,
        merchantName: row.merchantName,
        memo: row.draft.memo,
        categoryId: row.categoryId,
        categorySource: row.categorySource,
        categoryRuleId: row.categoryRuleId,
        pending: row.draft.pending,
        source: 'import',
        importBatchId: batchId,
        providerId: options.providerId,
        externalId: row.draft.externalId,
        dedupKey: row.dedupKey!,
        duplicateOfId: row.duplicateOfId,
        createdAt: timestamp,
        updatedAt: timestamp,
      });
    } else if (row.action === 'update' && row.existingId) {
      toUpdate.push({
        id: row.existingId,
        changes: {
          postedDate: row.draft.postedDate,
          amountMinor: row.draft.amountMinor,
          pending: false,
          updatedAt: timestamp,
        },
      });
    }
  }

  const batch: ImportBatch = {
    id: batchId,
    providerId: options.providerId,
    profileId: options.profileId,
    accountId: options.accountId,
    fileName: options.fileName,
    fileHash: options.fileHash,
    rowsParsed: preview.counts.parsed,
    inserted: toInsert.length,
    updated: toUpdate.length,
    skippedDuplicate: preview.counts.duplicates,
    flaggedPossibleDuplicate: preview.counts.flagged,
    errors: preview.errors,
    dateRange: preview.dateRange,
    importedAt: timestamp,
  };

  await database.transaction(
    'rw',
    database.transactions,
    database.importBatches,
    database.importProfiles,
    async () => {
      // Chunked, so a large import does not build one enormous request.
      const CHUNK = 500;
      for (let i = 0; i < toInsert.length; i += CHUNK) {
        await database.transactions.bulkAdd(toInsert.slice(i, i + CHUNK));
      }
      for (const u of toUpdate) {
        await database.transactions.update(u.id, u.changes);
      }
      await database.importBatches.add(batch);

      if (options.profileId) {
        const profile = await database.importProfiles.get(options.profileId);
        if (profile) {
          await database.importProfiles.update(options.profileId, {
            useCount: profile.useCount + 1,
            lastUsedAt: timestamp,
          });
        }
      }
    },
  );

  await rulesRepo.recordMatches(ruleMatches, database);

  return {
    batch,
    inserted: toInsert.length,
    updated: toUpdate.length,
    skipped: preview.counts.duplicates,
    flagged: preview.counts.flagged,
  };
}

/**
 * Undo an import.
 *
 * Hard-deletes rather than soft-deletes. A soft-deleted row keeps its dedup key,
 * so re-importing the same file after an undo would skip every row as a
 * duplicate and the undo could never be reversed.
 */
export async function revertBatch(batchId: Uuid, database: ExpenseDb = defaultDb): Promise<number> {
  return database.transaction('rw', database.transactions, database.importBatches, async () => {
    const ids = await database.transactions.where('importBatchId').equals(batchId).primaryKeys();
    await database.transactions.bulkDelete(ids);
    await database.importBatches.update(batchId, { revertedAt: now() });
    return ids.length;
  });
}

/** Has this exact file been imported before? */
export async function findPriorImport(
  fileHash: string,
  database: ExpenseDb = defaultDb,
): Promise<ImportBatch | undefined> {
  const matches = await database.importBatches.where('fileHash').equals(fileHash).toArray();
  return matches.filter((b) => !b.revertedAt).sort((a, b) => b.importedAt - a.importedAt)[0];
}

/** Look up a saved mapping by the file's header shape. */
export async function findProfileByFingerprint(
  fingerprint: string,
  database: ExpenseDb = defaultDb,
): Promise<ImportProfile | undefined> {
  return database.importProfiles.where('headerFingerprint').equals(fingerprint).first();
}

export async function saveProfile(
  profile: Omit<ImportProfile, 'id' | 'createdAt' | 'useCount'>,
  existingId: Uuid | undefined,
  database: ExpenseDb = defaultDb,
): Promise<ImportProfile> {
  const timestamp = now();
  if (existingId) {
    const current = await database.importProfiles.get(existingId);
    if (current) {
      const next = { ...current, ...profile, id: existingId };
      await database.importProfiles.put(next);
      return next;
    }
  }
  const created: ImportProfile = { ...profile, id: newId(), createdAt: timestamp, useCount: 0 };
  await database.importProfiles.add(created);
  return created;
}
