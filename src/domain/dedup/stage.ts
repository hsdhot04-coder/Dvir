/**
 * Deduplication.
 *
 * Pure: takes incoming drafts plus the existing rows they could collide with,
 * and decides insert / skip / update / flag-for-review. No DB access, so the
 * whole matrix of overlapping-import cases is testable in isolation.
 *
 * Four tiers, in order of how much they can be trusted:
 *
 *   1. Stable external id (OFX FITID). Exact. A hit is a duplicate — except when
 *      the stored row is pending and the incoming one is posted, which is an
 *      UPDATE, since banks reuse the FITID across that transition.
 *   2. Deterministic content key with an ordinal. Handles CSV, which has no
 *      stable ids. See below.
 *   3. Fuzzy near-duplicate. Flagged for review, NEVER dropped automatically.
 *   4. Everything else is new.
 *
 * The ordinal in tier 2 is the subtle part. Two real $4.75 coffees at the same
 * shop on the same day produce identical (date, amount, description) triples but
 * are not duplicates. So occurrences within a triple are numbered: the Nth
 * incoming occurrence matches the Nth stored one. Re-importing an identical file
 * inserts nothing; a file that genuinely adds a third coffee inserts exactly one
 * row.
 */

import type { IsoDate, Minor, Transaction, Uuid } from '../types';
import { dedupPrefix, descriptionsSimilar } from './key';
import { diffDays } from '../dates';

export interface DedupCandidate {
  externalId?: string;
  postedDate: IsoDate;
  amountMinor: Minor;
  descriptionRaw: string;
  pending?: boolean;
}

export type DedupDecision =
  | { action: 'insert'; dedupKey: string; duplicateOfId?: Uuid }
  | { action: 'skip'; reason: 'external-id' | 'content-key'; existingId: Uuid }
  | { action: 'update'; existingId: Uuid; reason: 'pending-posted' };

export interface DedupOptions {
  /** How far apart two rows can sit and still be considered the same charge. */
  fuzzyWindowDays?: number;
  /** Token-similarity threshold for the fuzzy tier. */
  fuzzyThreshold?: number;
  /** Set false to turn the review tier off entirely. */
  enableFuzzy?: boolean;
}

const DEFAULTS: Required<DedupOptions> = {
  fuzzyWindowDays: 4,
  fuzzyThreshold: 0.6,
  enableFuzzy: true,
};

export interface DedupResult {
  decisions: DedupDecision[];
  inserted: number;
  skipped: number;
  updated: number;
  flagged: number;
}

/**
 * @param incoming   drafts in file order — order matters for ordinal assignment
 * @param existing   stored transactions for the SAME account (dedup is always
 *                   account-scoped: the same charge on two cards is two rows)
 */
export function dedupe(
  incoming: readonly DedupCandidate[],
  existing: readonly Transaction[],
  options: DedupOptions = {},
): DedupResult {
  const opts = { ...DEFAULTS, ...options };

  const byExternalId = new Map<string, Transaction>();
  for (const t of existing) {
    if (t.externalId) byExternalId.set(t.externalId, t);
  }

  // Count how many rows already exist for each content-key prefix, so incoming
  // ordinals continue from where the stored data leaves off.
  const storedOrdinals = new Map<string, number>();
  for (const t of existing) {
    const lastPipe = t.dedupKey.lastIndexOf('|');
    if (lastPipe < 0) continue;
    const prefix = t.dedupKey.slice(0, lastPipe);
    storedOrdinals.set(prefix, (storedOrdinals.get(prefix) ?? 0) + 1);
  }

  // Existing rows keyed by prefix, so a content-key hit can name the row it
  // matched rather than just reporting "duplicate".
  const existingByPrefix = new Map<string, Transaction[]>();
  for (const t of existing) {
    const lastPipe = t.dedupKey.lastIndexOf('|');
    if (lastPipe < 0) continue;
    const prefix = t.dedupKey.slice(0, lastPipe);
    const bucket = existingByPrefix.get(prefix);
    if (bucket) bucket.push(t);
    else existingByPrefix.set(prefix, [t]);
  }

  const seenInBatch = new Map<string, number>();
  const decisions: DedupDecision[] = [];
  let inserted = 0;
  let skipped = 0;
  let updated = 0;
  let flagged = 0;

  for (const candidate of incoming) {
    // --- Tier 1: stable external id ---
    if (candidate.externalId) {
      const match = byExternalId.get(candidate.externalId);
      if (match) {
        // A pending row that has now posted is the same transaction reaching its
        // final state, not a duplicate to discard.
        if (match.pending && !candidate.pending) {
          decisions.push({ action: 'update', existingId: match.id, reason: 'pending-posted' });
          updated++;
        } else {
          decisions.push({ action: 'skip', reason: 'external-id', existingId: match.id });
          skipped++;
        }
        continue;
      }
    }

    // --- Tier 2: content key with ordinal ---
    const prefix = dedupPrefix(candidate.postedDate, candidate.amountMinor, candidate.descriptionRaw);
    const alreadyStored = storedOrdinals.get(prefix) ?? 0;
    const seenSoFar = seenInBatch.get(prefix) ?? 0;
    const ordinal = seenSoFar;
    seenInBatch.set(prefix, seenSoFar + 1);

    if (ordinal < alreadyStored) {
      const matches = existingByPrefix.get(prefix) ?? [];
      const match = matches[ordinal] ?? matches[0];
      decisions.push({
        action: 'skip',
        reason: 'content-key',
        existingId: match?.id ?? '',
      });
      skipped++;
      continue;
    }

    // --- Tier 3: fuzzy near-duplicate, flagged for review ---
    let duplicateOfId: Uuid | undefined;
    if (opts.enableFuzzy) {
      const near = findNearDuplicate(candidate, existing, opts);
      if (near) {
        duplicateOfId = near.id;
        flagged++;
      }
    }

    decisions.push({
      action: 'insert',
      dedupKey: `${prefix}|${ordinal}`,
      duplicateOfId,
    });
    inserted++;
  }

  return { decisions, inserted, skipped, updated, flagged };
}

/**
 * Look for the same charge shifted by a day or two, or described slightly
 * differently, in the surrounding window.
 *
 * These are flagged, never dropped. A visible duplicate the user can delete is a
 * far better failure than a real transaction silently discarded because two
 * exports disagreed about a posting date.
 */
function findNearDuplicate(
  candidate: DedupCandidate,
  existing: readonly Transaction[],
  opts: Required<DedupOptions>,
): Transaction | undefined {
  for (const t of existing) {
    if (t.deletedAt) continue;
    if (t.amountMinor !== candidate.amountMinor) continue;
    const gap = Math.abs(diffDays(t.postedDate, candidate.postedDate));
    if (gap === 0 || gap > opts.fuzzyWindowDays) continue;
    if (descriptionsSimilar(t.descriptionRaw, candidate.descriptionRaw, opts.fuzzyThreshold)) {
      return t;
    }
  }
  return undefined;
}

/**
 * Fraction of drafts that are inflows.
 *
 * Drives the sign-convention confirmation. A checking-account export that comes
 * out mostly positive almost certainly uses "positive = withdrawal", and getting
 * that wrong is the single most damaging import bug: every expense becomes
 * income and every total inverts.
 */
export function inflowRatio(drafts: ReadonlyArray<{ amountMinor: Minor }>): number {
  if (drafts.length === 0) return 0;
  const inflows = drafts.filter((d) => d.amountMinor > 0).length;
  return inflows / drafts.length;
}

/** True when the sign convention looks inverted and the user should confirm. */
export function signLooksInverted(
  drafts: ReadonlyArray<{ amountMinor: Minor }>,
  threshold = 0.7,
): boolean {
  return drafts.length >= 5 && inflowRatio(drafts) > threshold;
}
