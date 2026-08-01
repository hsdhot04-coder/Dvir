import Papa from 'papaparse';
import type {
  InspectResult,
  PullRequest,
  PullResult,
  TransactionDraft,
  TransactionProvider,
} from '../types';
import type { AmountMode, ImportProfile } from '@/domain/types';
import { parseMoney } from '@/domain/money';
import { detectColumns, headerFingerprint, parseDateWith } from './detectColumns';

const SAMPLE_ROWS = 20;

/**
 * Find the header row.
 *
 * Some exports prefix the real table with metadata lines ("Account Number:
 * ****1234", a blank line, then the header). The header is taken to be the first
 * line with the most non-empty, mostly-non-numeric cells — scanning rather than
 * assuming line 0 is what makes those files work without asking the user.
 */
export function findHeaderRow(lines: string[][], maxScan = 10): number {
  let bestIndex = 0;
  let bestScore = -1;

  for (let i = 0; i < Math.min(maxScan, lines.length); i++) {
    const cells = lines[i] ?? [];
    const nonEmpty = cells.filter((c) => c.trim() !== '');
    if (nonEmpty.length < 2) continue;
    // Dates and amounts must count as non-textual, so the character class has to
    // include '/', ':' and '-'. Without them '03/15/2026' reads as prose and a
    // data row can outscore the real header.
    const textual = nonEmpty.filter((c) => !/^[\d\s$.,:/()-]+$/.test(c.trim())).length;
    const score = textual * 2 + nonEmpty.length;
    if (score > bestScore) {
      bestScore = score;
      bestIndex = i;
    }
  }
  return bestIndex;
}

function decodeText(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  // Strip a UTF-8 BOM, which otherwise becomes part of the first header cell
  // and silently breaks every header match.
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return new TextDecoder('utf-8').decode(bytes.subarray(3));
  }
  return new TextDecoder('utf-8').decode(bytes);
}

interface ParsedCsv {
  headers: string[];
  rows: Array<Record<string, string>>;
  delimiter: string;
  skipLines: number;
}

export function parseCsvText(text: string, skipLines?: number): ParsedCsv {
  const probe = Papa.parse<string[]>(text, { skipEmptyLines: 'greedy' });
  const grid = (probe.data ?? []).filter((r) => Array.isArray(r));
  const headerIndex = skipLines ?? findHeaderRow(grid);
  const delimiter = probe.meta?.delimiter ?? ',';

  const body = grid.slice(headerIndex);
  const headerCells = (body[0] ?? []).map((h, i) => {
    const trimmed = (h ?? '').trim();
    return trimmed === '' ? `Column ${i + 1}` : trimmed;
  });

  const rows: Array<Record<string, string>> = [];
  for (let i = 1; i < body.length; i++) {
    const cells = body[i] ?? [];
    // A trailing row of nothing but empty cells is padding, not data.
    if (cells.every((c) => (c ?? '').trim() === '')) continue;
    const record: Record<string, string> = {};
    headerCells.forEach((h, idx) => {
      record[h] = (cells[idx] ?? '').trim();
    });
    rows.push(record);
  }

  return { headers: headerCells, rows, delimiter, skipLines: headerIndex };
}

/** Resolve the signed amount for one row according to the profile's amount mode. */
export function resolveAmount(
  row: Record<string, string>,
  mode: AmountMode,
): { ok: true; value: number } | { ok: false; message: string } {
  switch (mode.kind) {
    case 'single': {
      const parsed = parseMoney(row[mode.amountColumn] ?? '');
      if (!parsed.ok) {
        return {
          ok: false,
          message: `Could not read an amount from "${mode.amountColumn}" (value: ${JSON.stringify(row[mode.amountColumn] ?? '')})`,
        };
      }
      return { ok: true, value: mode.negateAll ? -parsed.value : parsed.value };
    }
    case 'debit-credit': {
      // Either column may legitimately be blank on any given row, so an empty
      // cell means zero rather than a parse failure.
      const readSide = (column: string): { ok: true; value: number } | { ok: false; message: string } => {
        const raw = (row[column] ?? '').trim();
        if (raw === '') return { ok: true, value: 0 };
        const parsed = parseMoney(raw);
        if (!parsed.ok) {
          return { ok: false, message: `Could not read "${column}" (value: ${JSON.stringify(raw)}).` };
        }
        return { ok: true, value: Math.abs(parsed.value) };
      };

      const debit = readSide(mode.debitColumn);
      if (!debit.ok) return debit;
      const credit = readSide(mode.creditColumn);
      if (!credit.ok) return credit;

      if (debit.value === 0 && credit.value === 0) {
        return { ok: false, message: 'Both the debit and credit columns are empty.' };
      }
      // Debit is money out, so it carries the negative sign.
      return { ok: true, value: credit.value - debit.value };
    }
    case 'signed-by-type': {
      const parsed = parseMoney(row[mode.amountColumn] ?? '');
      if (!parsed.ok) return { ok: false, message: `Could not read "${mode.amountColumn}".` };
      const type = (row[mode.typeColumn] ?? '').trim().toLowerCase();
      const isDebit = mode.debitValues.some((v) => type === v || type.startsWith(v));
      const isCredit = mode.creditValues.some((v) => type === v || type.startsWith(v));
      if (!isDebit && !isCredit) {
        return { ok: false, message: `Unrecognised transaction type "${row[mode.typeColumn] ?? ''}".` };
      }
      return { ok: true, value: isDebit ? -Math.abs(parsed.value) : Math.abs(parsed.value) };
    }
    default:
      return { ok: false, message: 'Unsupported amount configuration.' };
  }
}

export function buildDescription(row: Record<string, string>, profile: ImportProfile): string {
  const parts = [row[profile.columns.description] ?? ''];
  for (const extra of profile.columns.descriptionExtra ?? []) {
    const value = row[extra];
    if (value && value.trim() !== '') parts.push(value.trim());
  }
  return parts.join(' ').replace(/\s+/g, ' ').trim();
}

/** Map one parsed CSV row into a draft, or explain why it could not be mapped. */
export function rowToDraft(
  row: Record<string, string>,
  profile: ImportProfile,
  currency: string,
): { ok: true; draft: TransactionDraft } | { ok: false; message: string } {
  const rawDate = row[profile.columns.postedDate] ?? '';
  const postedDate = parseDateWith(profile.dateFormat, rawDate);
  if (!postedDate) {
    // Never fall back to today: a wrong date is worse than a rejected row,
    // because it silently lands in the wrong month's totals.
    return {
      ok: false,
      message: `Could not read the date ${JSON.stringify(rawDate)} using ${profile.dateFormat}.`,
    };
  }

  const amount = resolveAmount(row, profile.amount);
  if (!amount.ok) return { ok: false, message: amount.message };

  const description = buildDescription(row, profile);
  if (description === '') return { ok: false, message: 'The description column is empty.' };

  const transactionDate = profile.columns.transactionDate
    ? parseDateWith(profile.dateFormat, row[profile.columns.transactionDate] ?? '')
    : null;

  return {
    ok: true,
    draft: {
      postedDate,
      transactionDate: transactionDate ?? undefined,
      amountMinor: amount.value,
      currency,
      descriptionRaw: description,
      memo: profile.columns.memo ? row[profile.columns.memo] || undefined : undefined,
      checkNumber: profile.columns.checkNumber ? row[profile.columns.checkNumber] || undefined : undefined,
      categoryHint: profile.columns.category ? row[profile.columns.category] || undefined : undefined,
      raw: { ...row },
    },
  };
}

export class CsvFileProvider implements TransactionProvider {
  readonly id = 'file-csv';
  readonly displayName = 'CSV file';
  readonly capabilities = {
    mode: 'file' as const,
    stableIds: false,
    discoversAccounts: false,
    supportsBalances: false,
    supportsPending: false,
    supportsIncrementalSync: false,
    requiresNetwork: false,
    acceptsFileTypes: ['.csv', '.txt', '.tsv'],
  };

  async inspect(file: File): Promise<InspectResult> {
    const text = decodeText(await file.arrayBuffer());
    const { headers, rows, delimiter, skipLines } = parseCsvText(text);
    const sample = rows.slice(0, SAMPLE_ROWS);
    const detection = detectColumns(headers, sample);

    return {
      format: 'csv',
      headers,
      sampleRows: sample,
      headerFingerprint: headerFingerprint(headers),
      confidence: detection.confidence,
      dateFormatAmbiguous: detection.dateFormatAmbiguous,
      dateFormatCandidates: detection.dateFormatCandidates,
      proposedProfile: {
        name: file.name.replace(/\.[^.]+$/, ''),
        format: 'csv',
        headerFingerprint: headerFingerprint(headers),
        delimiter,
        skipLines,
        hasHeader: true,
        columns: detection.columns,
        amount: detection.amount,
        dateFormat: detection.dateFormat,
      },
    };
  }

  async pull(req: PullRequest): Promise<PullResult> {
    const payload = req.payload;
    if (!payload) throw new Error('The CSV provider needs a file to import.');

    const { profile, file } = payload;
    const text = decodeText(await file.arrayBuffer());
    const { rows } = parseCsvText(text, profile.skipLines);

    const drafts: TransactionDraft[] = [];
    const errors: PullResult['errors'] = [];
    let minDate: string | undefined;
    let maxDate: string | undefined;

    rows.forEach((row, index) => {
      const result = rowToDraft(row, profile, 'USD');
      if (!result.ok) {
        // Row numbers are 1-based and account for the header, so they line up
        // with what the user sees in a spreadsheet.
        errors.push({ row: index + 2 + (profile.skipLines ?? 0), message: result.message, raw: row });
        return;
      }
      drafts.push(result.draft);
      if (!minDate || result.draft.postedDate < minDate) minDate = result.draft.postedDate;
      if (!maxDate || result.draft.postedDate > maxDate) maxDate = result.draft.postedDate;
      req.onProgress?.(drafts.length, rows.length);
    });

    return {
      drafts,
      errors,
      dateRange: minDate && maxDate ? { from: minDate, to: maxDate } : undefined,
    };
  }
}

export const csvProvider = new CsvFileProvider();
