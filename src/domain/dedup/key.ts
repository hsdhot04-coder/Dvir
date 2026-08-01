/**
 * Deduplication keys.
 *
 * You re-download overlapping statement ranges constantly — NFCU's export
 * windows are short, so month 4 shows up in three separate downloads. Importing
 * the same rows twice must be a no-op, while a genuinely new charge that happens
 * to look identical to an old one must still land.
 *
 * The key is `postedDate|amountMinor|descKey|ordinal`.
 *
 * The ordinal is the subtle part. Two real $4.75 coffees at the same shop on the
 * same day are NOT duplicates, but they produce identical date/amount/description
 * triples. So occurrences within a triple are numbered: the Nth occurrence in the
 * incoming file matches the Nth occurrence already stored. Re-importing an
 * identical file yields zero inserts; a file that legitimately adds a third
 * coffee inserts exactly one row.
 */

import type { IsoDate, Minor } from '../types';
import { normalizeMerchant } from '../merchant/normalize';

/** Length of the description slice that participates in the key. */
const DESC_KEY_LENGTH = 40;

/**
 * The description component of a dedup key.
 *
 * Uses the normalised merchant rather than the raw string so that a bank
 * tweaking trailing location noise between two exports does not manufacture a
 * duplicate. Falls back to a squashed raw description when normalisation
 * produces nothing.
 */
export function descKey(descriptionRaw: string): string {
  const normalized = normalizeMerchant(descriptionRaw);
  const base =
    normalized !== ''
      ? normalized
      : descriptionRaw.toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim();
  return base.slice(0, DESC_KEY_LENGTH);
}

/** The key prefix shared by all occurrences of one (date, amount, description) triple. */
export function dedupPrefix(postedDate: IsoDate, amountMinor: Minor, description: string): string {
  return `${postedDate}|${amountMinor}|${descKey(description)}`;
}

/** The full key for the `ordinal`-th occurrence (0-based) of a triple. */
export function makeDedupKey(
  postedDate: IsoDate,
  amountMinor: Minor,
  description: string,
  ordinal = 0,
): string {
  return `${dedupPrefix(postedDate, amountMinor, description)}|${ordinal}`;
}

/** Split a stored key back into its prefix and ordinal. */
export function parseDedupKey(key: string): { prefix: string; ordinal: number } | null {
  const lastPipe = key.lastIndexOf('|');
  if (lastPipe < 0) return null;
  const ordinal = Number(key.slice(lastPipe + 1));
  if (!Number.isInteger(ordinal) || ordinal < 0) return null;
  return { prefix: key.slice(0, lastPipe), ordinal };
}

/**
 * Token-set Jaccard similarity, 0..1. Used by the fuzzy near-duplicate tier and
 * by recurrence grouping.
 */
export function tokenSimilarity(a: string, b: string): number {
  const ta = new Set(a.split(/\s+/).filter(Boolean));
  const tb = new Set(b.split(/\s+/).filter(Boolean));
  if (ta.size === 0 && tb.size === 0) return 1;
  if (ta.size === 0 || tb.size === 0) return 0;
  let intersection = 0;
  for (const t of ta) if (tb.has(t)) intersection++;
  const union = ta.size + tb.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

/**
 * Are two descriptions similar enough to be the same transaction seen twice?
 *
 * Either a decent token overlap, or one being a meaningful prefix of the other —
 * exports do truncate descriptions at different widths.
 */
export function descriptionsSimilar(a: string, b: string, threshold = 0.6): boolean {
  const ka = descKey(a);
  const kb = descKey(b);
  if (ka === kb) return true;
  if (ka.length >= 10 && kb.length >= 10 && (ka.startsWith(kb) || kb.startsWith(ka))) return true;
  return tokenSimilarity(ka, kb) >= threshold;
}
