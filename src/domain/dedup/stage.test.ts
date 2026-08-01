import { describe, it, expect, beforeEach } from 'vitest';
import { dedupe, inflowRatio, signLooksInverted, type DedupCandidate } from './stage';
import { descKey, makeDedupKey, tokenSimilarity, descriptionsSimilar, parseDedupKey } from './key';
import { makeTransaction, resetFactories } from '@/test/factories';
import type { Transaction } from '@/domain/types';

beforeEach(resetFactories);

function draft(
  postedDate: string,
  amountMinor: number,
  descriptionRaw: string,
  extra: Partial<DedupCandidate> = {},
): DedupCandidate {
  return { postedDate, amountMinor, descriptionRaw, ...extra };
}

/** Commit a batch of decisions into a stored-row array, as the real pipeline does. */
function commit(incoming: DedupCandidate[], existing: Transaction[]): Transaction[] {
  const result = dedupe(incoming, existing);
  const next = [...existing];
  result.decisions.forEach((decision, i) => {
    if (decision.action !== 'insert') return;
    const c = incoming[i]!;
    next.push(
      makeTransaction({
        postedDate: c.postedDate,
        amountMinor: c.amountMinor,
        descriptionRaw: c.descriptionRaw,
        externalId: c.externalId,
        dedupKey: decision.dedupKey,
        duplicateOfId: decision.duplicateOfId,
      }),
    );
  });
  return next;
}

describe('dedup key', () => {
  it('builds a key from date, amount, description and ordinal', () => {
    expect(makeDedupKey('2026-03-15', -475, 'SQ *BLUE BOTTLE COFF SF CA', 0)).toBe(
      '2026-03-15|-475|BLUE BOTTLE COFFEE|0',
    );
  });

  it('uses the normalised merchant so trailing noise changes do not create duplicates', () => {
    // A bank tweaking location noise between two exports must not manufacture a
    // duplicate.
    expect(descKey('STARBUCKS #1234 DENVER CO')).toBe(descKey('STARBUCKS #5678 AUSTIN TX'));
  });

  it('falls back to a squashed raw description when normalisation yields nothing', () => {
    expect(descKey('!!! ###')).toBe('');
  });

  it('round-trips through parseDedupKey', () => {
    const key = makeDedupKey('2026-03-15', -475, 'KROGER', 3);
    expect(parseDedupKey(key)).toEqual({ prefix: '2026-03-15|-475|KROGER', ordinal: 3 });
    expect(parseDedupKey('nonsense')).toBeNull();
  });

  it('measures token similarity', () => {
    expect(tokenSimilarity('BLUE BOTTLE COFFEE', 'BLUE BOTTLE COFFEE')).toBe(1);
    expect(tokenSimilarity('A B C D', 'A B C D')).toBe(1);
    expect(tokenSimilarity('KROGER', 'TARGET')).toBe(0);
    expect(tokenSimilarity('', '')).toBe(1);
  });

  it('treats a truncated description as the same', () => {
    expect(descriptionsSimilar('BLUE BOTTLE COFFEE COMPANY', 'BLUE BOTTLE COFFEE')).toBe(true);
    expect(descriptionsSimilar('KROGER', 'TARGET')).toBe(false);
  });
});

describe('re-import idempotence', () => {
  const file = [
    draft('2026-03-01', -2500, 'KROGER'),
    draft('2026-03-02', -1200, 'STARBUCKS'),
    draft('2026-03-05', 250000, 'PAYROLL DIRECT DEP'),
  ];

  it('inserts everything on a fresh import', () => {
    const result = dedupe(file, []);
    expect(result.inserted).toBe(3);
    expect(result.skipped).toBe(0);
  });

  it('re-importing the identical file is an exact no-op', () => {
    // The single most important property in the pipeline: NFCU's export windows
    // are short, so the same rows arrive again and again.
    const stored = commit(file, []);
    const second = dedupe(file, stored);
    expect(second.inserted).toBe(0);
    expect(second.skipped).toBe(3);
    expect(commit(file, stored)).toHaveLength(3);
  });

  it('re-importing three times still yields three rows', () => {
    let stored = commit(file, []);
    stored = commit(file, stored);
    stored = commit(file, stored);
    expect(stored).toHaveLength(3);
  });

  it('an overlapping export adds only the genuinely new rows', () => {
    const first = [
      draft('2026-01-10', -1000, 'KROGER'),
      draft('2026-02-10', -2000, 'TARGET'),
      draft('2026-03-10', -3000, 'AMAZON'),
    ];
    const overlapping = [
      draft('2026-02-10', -2000, 'TARGET'),
      draft('2026-03-10', -3000, 'AMAZON'),
      draft('2026-04-10', -4000, 'COSTCO'),
      draft('2026-05-10', -5000, 'SHELL'),
    ];
    const stored = commit(first, []);
    const result = dedupe(overlapping, stored);
    expect(result.inserted).toBe(2);
    expect(result.skipped).toBe(2);
  });
});

describe('the identical-same-day-charge case', () => {
  const two = [
    draft('2026-03-15', -475, 'BLUE BOTTLE'),
    draft('2026-03-15', -475, 'BLUE BOTTLE'),
  ];

  it('keeps two genuine identical charges on first import', () => {
    // Two real $4.75 coffees on one day are not duplicates.
    const result = dedupe(two, []);
    expect(result.inserted).toBe(2);
    expect(result.decisions.map((d) => (d.action === 'insert' ? d.dedupKey : null))).toEqual([
      '2026-03-15|-475|BLUE BOTTLE COFFEE|0',
      '2026-03-15|-475|BLUE BOTTLE COFFEE|1',
    ]);
  });

  it('skips both when the same file is imported again', () => {
    const stored = commit(two, []);
    const again = dedupe(two, stored);
    expect(again.inserted).toBe(0);
    expect(again.skipped).toBe(2);
  });

  it('adds exactly one row when a third identical charge genuinely appears', () => {
    const stored = commit(two, []);
    const three = [...two, draft('2026-03-15', -475, 'BLUE BOTTLE')];
    const result = dedupe(three, stored);
    expect(result.inserted).toBe(1);
    expect(result.skipped).toBe(2);
    expect(commit(three, stored)).toHaveLength(3);
  });
});

describe('stable external ids', () => {
  it('skips a row whose FITID is already stored', () => {
    const stored = [makeTransaction({ externalId: 'FIT-1', postedDate: '2026-03-01' })];
    const result = dedupe([draft('2026-03-01', -1000, 'KROGER', { externalId: 'FIT-1' })], stored);
    expect(result.skipped).toBe(1);
    expect(result.decisions[0]).toMatchObject({ action: 'skip', reason: 'external-id' });
  });

  it('updates rather than skips when a pending row has now posted', () => {
    // Banks reuse the FITID across the pending-to-posted transition, so this is
    // the same transaction reaching its final state.
    const stored = [makeTransaction({ externalId: 'FIT-1', pending: true })];
    const result = dedupe([draft('2026-03-02', -1000, 'KROGER', { externalId: 'FIT-1' })], stored);
    expect(result.updated).toBe(1);
    expect(result.decisions[0]).toMatchObject({ action: 'update', reason: 'pending-posted' });
  });

  it('prefers the external id over the content key when they disagree', () => {
    // Same FITID, different posted date after settlement: still one transaction.
    const stored = [
      makeTransaction({ externalId: 'FIT-9', postedDate: '2026-03-01', amountMinor: -1000 }),
    ];
    const result = dedupe(
      [draft('2026-03-03', -1000, 'COMPLETELY DIFFERENT', { externalId: 'FIT-9' })],
      stored,
    );
    expect(result.inserted).toBe(0);
    expect(result.skipped).toBe(1);
  });
});

describe('fuzzy near-duplicates', () => {
  it('flags a date-shifted match for review instead of dropping it', () => {
    // Silently dropping here would lose a real transaction — a worse failure
    // than a visible duplicate the user can delete.
    const stored = [
      makeTransaction({ postedDate: '2026-03-15', amountMinor: -4599, descriptionRaw: 'ACME HARDWARE STORE' }),
    ];
    const result = dedupe(
      [draft('2026-03-17', -4599, 'ACME HARDWARE STORE')],
      stored,
    );
    expect(result.inserted).toBe(1);
    expect(result.flagged).toBe(1);
    expect(result.decisions[0]).toMatchObject({ action: 'insert' });
    expect((result.decisions[0] as { duplicateOfId?: string }).duplicateOfId).toBe(stored[0]!.id);
  });

  it('does not flag when the amount differs', () => {
    const stored = [
      makeTransaction({ postedDate: '2026-03-15', amountMinor: -4599, descriptionRaw: 'ACME HARDWARE' }),
    ];
    const result = dedupe([draft('2026-03-16', -4600, 'ACME HARDWARE')], stored);
    expect(result.flagged).toBe(0);
  });

  it('does not flag outside the window', () => {
    const stored = [
      makeTransaction({ postedDate: '2026-03-01', amountMinor: -4599, descriptionRaw: 'ACME HARDWARE' }),
    ];
    const result = dedupe([draft('2026-03-20', -4599, 'ACME HARDWARE')], stored);
    expect(result.flagged).toBe(0);
  });

  it('can be turned off', () => {
    const stored = [
      makeTransaction({ postedDate: '2026-03-15', amountMinor: -4599, descriptionRaw: 'ACME HARDWARE' }),
    ];
    const result = dedupe([draft('2026-03-17', -4599, 'ACME HARDWARE')], stored, { enableFuzzy: false });
    expect(result.flagged).toBe(0);
  });

  it('ignores deleted rows when looking for near duplicates', () => {
    const stored = [
      makeTransaction({
        postedDate: '2026-03-15',
        amountMinor: -4599,
        descriptionRaw: 'ACME HARDWARE',
        deletedAt: 1,
      }),
    ];
    expect(dedupe([draft('2026-03-17', -4599, 'ACME HARDWARE')], stored).flagged).toBe(0);
  });
});

describe('sign convention detection', () => {
  it('computes the inflow ratio', () => {
    expect(inflowRatio([{ amountMinor: 100 }, { amountMinor: -100 }])).toBe(0.5);
    expect(inflowRatio([])).toBe(0);
  });

  it('flags an export whose purchases are recorded as positive', () => {
    // A checking export that is mostly positive almost certainly means
    // "positive = withdrawal". Getting this wrong turns every expense into
    // income and inverts every total in the app.
    const mostlyPositive = Array.from({ length: 10 }, (_, i) => ({
      amountMinor: i < 9 ? 5000 : -5000,
    }));
    expect(signLooksInverted(mostlyPositive)).toBe(true);
  });

  it('does not flag a normal checking export', () => {
    const normal = Array.from({ length: 10 }, (_, i) => ({ amountMinor: i < 2 ? 5000 : -5000 }));
    expect(signLooksInverted(normal)).toBe(false);
  });

  it('does not flag a tiny sample', () => {
    expect(signLooksInverted([{ amountMinor: 100 }, { amountMinor: 200 }])).toBe(false);
  });
});
