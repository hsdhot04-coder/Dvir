import { describe, it, expect } from 'vitest';
import { csvProvider, parseCsvText, findHeaderRow, resolveAmount, rowToDraft } from './provider';
import { detectColumns, headerFingerprint, parseDateWith, normalizeHeader } from './detectColumns';
import {
  generateStream,
  toCsvCheckingA,
  toCsvCheckingB,
  toCsvCredit,
  toCsvWithPreamble,
  toCsvAmbiguousDates,
} from '@/test/fixtures/generate';
import type { ImportProfile } from '@/domain/types';

const data = generateStream();

function fileOf(content: string, name = 'test.csv'): File {
  return new File([content], name, { type: 'text/csv' });
}

function profileOf(partial: Partial<ImportProfile>): ImportProfile {
  return {
    id: 'p1',
    name: 'test',
    format: 'csv',
    headerFingerprint: '',
    hasHeader: true,
    columns: { postedDate: 'Date', description: 'Description' },
    amount: { kind: 'single', amountColumn: 'Amount', negateAll: false },
    dateFormat: 'MM/dd/yyyy',
    createdAt: 0,
    useCount: 0,
    ...partial,
  };
}

describe('csv parsing basics', () => {
  it('handles quoted fields with embedded commas', () => {
    const { headers, rows } = parseCsvText('Date,Description,Amount\n03/15/2026,"KROGER, INC",-12.34\n');
    expect(headers).toEqual(['Date', 'Description', 'Amount']);
    expect(rows[0]!.Description).toBe('KROGER, INC');
  });

  it('strips a UTF-8 BOM so the first header still matches', async () => {
    // A BOM left in place becomes part of the first header cell and silently
    // breaks every header pattern.
    const withBom = '﻿Date,Description,Amount\n03/15/2026,KROGER,-12.34\n';
    const result = await csvProvider.inspect(fileOf(withBom));
    expect(result.headers[0]).toBe('Date');
  });

  it('finds the header row past metadata lines', () => {
    const grid = [
      ['Navy Federal Credit Union'],
      ['Account Number: ****1234'],
      [],
      ['Date', 'Description', 'Amount', 'Balance'],
      ['03/15/2026', 'KROGER', '-12.34', '100.00'],
    ];
    expect(findHeaderRow(grid)).toBe(3);
  });

  it('names unnamed columns rather than dropping them', () => {
    const { headers } = parseCsvText('Date,,Amount\n03/15/2026,x,-1.00\n');
    expect(headers[1]).toBe('Column 2');
  });
});

describe('header fingerprinting', () => {
  it('is order-independent, so a reordered export still matches its profile', () => {
    expect(headerFingerprint(['Date', 'Description', 'Amount'])).toBe(
      headerFingerprint(['Amount', 'Date', 'Description']),
    );
  });

  it('differs for a different column set', () => {
    expect(headerFingerprint(['Date', 'Amount'])).not.toBe(
      headerFingerprint(['Date', 'Amount', 'Balance']),
    );
  });

  it('normalises header punctuation and case', () => {
    expect(normalizeHeader('Posting Date')).toBe('postingdate');
    expect(normalizeHeader('Check No.')).toBe('checkno');
  });
});

describe('date formats', () => {
  it.each([
    ['MM/dd/yyyy', '03/15/2026', '2026-03-15'],
    ['dd/MM/yyyy', '15/03/2026', '2026-03-15'],
    ['yyyy-MM-dd', '2026-03-15', '2026-03-15'],
    ['yyyyMMdd', '20260315', '2026-03-15'],
    ['MMM d, yyyy', 'Mar 15, 2026', '2026-03-15'],
    ['d MMM yyyy', '15 Mar 2026', '2026-03-15'],
    ['MM/dd/yyyy', '3/5/26', '2026-03-05'],
  ])('%s parses %s', (format, raw, expected) => {
    expect(parseDateWith(format, raw)).toBe(expected);
  });

  it('rejects impossible dates rather than rolling them over', () => {
    expect(parseDateWith('MM/dd/yyyy', '02/30/2026')).toBeNull();
    expect(parseDateWith('MM/dd/yyyy', '13/01/2026')).toBeNull();
  });
});

describe('detection: debit/credit pair with a balance column', () => {
  it('maps every field and does not mistake balance for amount', async () => {
    const result = await csvProvider.inspect(fileOf(toCsvCheckingA(data)));
    expect(result.proposedProfile.columns.postedDate).toBe('Date');
    expect(result.proposedProfile.columns.description).toBe('Description');
    expect(result.proposedProfile.columns.balance).toBe('Balance');
    expect(result.proposedProfile.amount).toEqual({
      kind: 'debit-credit',
      debitColumn: 'Amount Debit',
      creditColumn: 'Amount Credit',
    });
    expect(result.proposedProfile.dateFormat).toBe('MM/dd/yyyy');
    expect(result.confidence.amount).toBeGreaterThan(0.6);
  });

  it('pulls correctly signed amounts', async () => {
    const result = await csvProvider.pull({
      payload: {
        file: fileOf(toCsvCheckingA(data)),
        accountId: 'a',
        profile: profileOf({
          columns: { postedDate: 'Date', description: 'Description' },
          amount: { kind: 'debit-credit', debitColumn: 'Amount Debit', creditColumn: 'Amount Credit' },
        }),
      },
    });
    expect(result.errors).toHaveLength(0);
    expect(result.drafts).toHaveLength(data.transactions.length);
    // Signs must survive the round trip exactly.
    expect(result.drafts.map((d) => d.amountMinor)).toEqual(
      data.transactions.map((t) => t.amountMinor),
    );
    expect(result.dateRange?.from).toBe(data.transactions[0]!.postedDate);
  });
});

describe('detection: single signed column, different names', () => {
  it('is not overfitted to one layout', async () => {
    // Same account, different column names and order. If detection only worked
    // on shape A it would be a hardcoded schema in disguise.
    const result = await csvProvider.inspect(fileOf(toCsvCheckingB(data)));
    expect(result.proposedProfile.columns.postedDate).toBe('Posting Date');
    expect(result.proposedProfile.columns.description).toBe('Payee');
    expect(result.proposedProfile.amount).toMatchObject({
      kind: 'single',
      amountColumn: 'Amount',
    });
    expect(result.proposedProfile.columns.balance).toBe('Running Balance');
  });
});

describe('detection: preamble lines', () => {
  it('skips metadata rows and finds the real header', async () => {
    const result = await csvProvider.inspect(fileOf(toCsvWithPreamble(data)));
    expect(result.headers).toContain('Date');
    expect(result.headers).toContain('Description');
    expect(result.proposedProfile.skipLines).toBeGreaterThan(0);
  });

  it('pulls the same rows as the version without a preamble', async () => {
    const inspected = await csvProvider.inspect(fileOf(toCsvWithPreamble(data)));
    const result = await csvProvider.pull({
      payload: {
        file: fileOf(toCsvWithPreamble(data)),
        accountId: 'a',
        profile: { ...inspected.proposedProfile, id: 'p', createdAt: 0, useCount: 0 },
      },
    });
    expect(result.drafts).toHaveLength(data.transactions.length);
  });
});

describe('detection: ambiguous dates', () => {
  it('reports ambiguity rather than silently guessing', async () => {
    // Every day component is 12 or less, so 03/04 could be March 4th or April
    // 3rd. Guessing here would silently reorder someone's year.
    const result = await csvProvider.inspect(fileOf(toCsvAmbiguousDates(data)));
    expect(result.dateFormatAmbiguous).toBe(true);
    expect(result.dateFormatCandidates).toEqual(['MM/dd/yyyy', 'dd/MM/yyyy']);
  });

  it('is not ambiguous when some day exceeds 12', async () => {
    const result = await csvProvider.inspect(fileOf(toCsvCheckingA(data)));
    expect(result.dateFormatAmbiguous).toBe(false);
  });
});

describe('detection: inverted sign convention', () => {
  it('reads a credit-card export that records purchases as positive', async () => {
    const inspected = await csvProvider.inspect(fileOf(toCsvCredit(data)));
    const result = await csvProvider.pull({
      payload: {
        file: fileOf(toCsvCredit(data)),
        accountId: 'a',
        profile: { ...inspected.proposedProfile, id: 'p', createdAt: 0, useCount: 0 },
      },
    });
    // The provider reports what the file says; the wizard asks the user about
    // the convention. Most rows here read as positive, which is the trigger.
    const positives = result.drafts.filter((d) => d.amountMinor > 0).length;
    expect(positives / result.drafts.length).toBeGreaterThan(0.7);
  });

  it('prefers the posted date when both dates are present', async () => {
    const inspected = await csvProvider.inspect(fileOf(toCsvCredit(data)));
    expect(inspected.proposedProfile.columns.postedDate).toBe('Posted Date');
    expect(inspected.proposedProfile.columns.transactionDate).toBe('Transaction Date');
  });
});

describe('resolveAmount', () => {
  it('treats a blank side of a debit/credit pair as zero', () => {
    const mode = { kind: 'debit-credit' as const, debitColumn: 'D', creditColumn: 'C' };
    expect(resolveAmount({ D: '12.34', C: '' }, mode)).toEqual({ ok: true, value: -1234 });
    expect(resolveAmount({ D: '', C: '99.00' }, mode)).toEqual({ ok: true, value: 9900 });
  });

  it('rejects a row where both sides are empty', () => {
    const mode = { kind: 'debit-credit' as const, debitColumn: 'D', creditColumn: 'C' };
    expect(resolveAmount({ D: '', C: '' }, mode).ok).toBe(false);
  });

  it('applies negateAll', () => {
    const mode = { kind: 'single' as const, amountColumn: 'A', negateAll: true };
    expect(resolveAmount({ A: '12.34' }, mode)).toEqual({ ok: true, value: -1234 });
  });

  it('signs by a type column', () => {
    const mode = {
      kind: 'signed-by-type' as const,
      amountColumn: 'A',
      typeColumn: 'T',
      debitValues: ['debit', 'dr'],
      creditValues: ['credit', 'cr'],
    };
    expect(resolveAmount({ A: '12.34', T: 'Debit' }, mode)).toEqual({ ok: true, value: -1234 });
    expect(resolveAmount({ A: '12.34', T: 'CREDIT' }, mode)).toEqual({ ok: true, value: 1234 });
    expect(resolveAmount({ A: '12.34', T: 'weird' }, mode).ok).toBe(false);
  });
});

describe('row errors', () => {
  it('rejects an unreadable date instead of defaulting it', () => {
    // Defaulting to today would silently drop the row into the wrong month's
    // totals with nothing to show the user something went wrong.
    const result = rowToDraft({ Date: 'not a date', Description: 'X', Amount: '-1.00' }, profileOf({}), 'USD');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toContain('date');
  });

  it('rejects an empty description', () => {
    const result = rowToDraft({ Date: '03/15/2026', Description: '', Amount: '-1.00' }, profileOf({}), 'USD');
    expect(result.ok).toBe(false);
  });

  it('surfaces bad rows with spreadsheet-aligned row numbers', async () => {
    const csv = 'Date,Description,Amount\n03/15/2026,KROGER,-12.34\nBAD,TARGET,-1.00\n';
    const result = await csvProvider.pull({
      payload: { file: fileOf(csv), accountId: 'a', profile: profileOf({ skipLines: 0 }) },
    });
    expect(result.drafts).toHaveLength(1);
    expect(result.errors).toHaveLength(1);
    // Header is line 1, first data row line 2, so the bad row is line 3.
    expect(result.errors[0]!.row).toBe(3);
  });

  it('joins extra description columns', () => {
    const result = rowToDraft(
      { Date: '03/15/2026', Description: 'KROGER', Extra: 'STORE 442', Amount: '-1.00' },
      profileOf({ columns: { postedDate: 'Date', description: 'Description', descriptionExtra: ['Extra'] } }),
      'USD',
    );
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.draft.descriptionRaw).toBe('KROGER STORE 442');
  });
});

describe('detectColumns directly', () => {
  it('returns zero confidence when nothing matches', () => {
    const result = detectColumns(['x', 'y'], [{ x: 'foo', y: 'bar' }]);
    expect(result.confidence.postedDate).toBe(0);
  });
});
