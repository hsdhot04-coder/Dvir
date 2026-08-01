import type {
  InspectResult,
  ProviderAccountInfo,
  PullRequest,
  PullResult,
  TransactionDraft,
  TransactionProvider,
} from '../types';
import { parseOfx, type OfxStatement } from './parse';
import { hashString } from '@/lib/hash';

function accountInfo(stmt: OfxStatement): ProviderAccountInfo {
  const mask = stmt.accountId.slice(-4);
  return {
    externalId: stmt.accountId,
    name: `${stmt.accountType === 'credit' ? 'Card' : 'Account'} ••${mask}`,
    type: stmt.accountType,
    mask,
    currency: stmt.currency,
    balanceMinor: stmt.balanceMinor,
    balanceAsOf: stmt.balanceAsOf,
  };
}

function toDrafts(stmt: OfxStatement): TransactionDraft[] {
  return stmt.transactions.map((t) => {
    // NAME and MEMO frequently carry different halves of the description; join
    // them only when they genuinely differ.
    const parts = [t.name, t.memo].filter((p): p is string => Boolean(p && p.trim()));
    const unique = parts.filter((p, i) => parts.findIndex((q) => q.toUpperCase() === p.toUpperCase()) === i);
    return {
      externalId: t.fitId,
      postedDate: t.postedDate,
      transactionDate: t.userDate,
      amountMinor: t.amountMinor,
      currency: stmt.currency,
      descriptionRaw: unique.join(' ').replace(/\s+/g, ' ').trim() || t.type || 'Transaction',
      memo: t.memo,
      checkNumber: t.checkNumber,
      raw: { ...t },
    };
  });
}

/**
 * OFX/QFX import.
 *
 * The good path. Unlike CSV this format is self-describing — it names its own
 * accounts, reports balances, and carries a stable FITID per transaction, which
 * makes deduplication exact instead of heuristic. Where Navy Federal offers
 * both, QFX is the better download.
 */
export class OfxFileProvider implements TransactionProvider {
  readonly id = 'file-ofx';
  readonly displayName = 'OFX / QFX file';
  readonly capabilities = {
    mode: 'file' as const,
    stableIds: true,
    discoversAccounts: true,
    supportsBalances: true,
    supportsPending: false,
    supportsIncrementalSync: false,
    requiresNetwork: false,
    acceptsFileTypes: ['.ofx', '.qfx'],
  };

  async inspect(file: File): Promise<InspectResult> {
    const result = parseOfx(await file.arrayBuffer());
    const fingerprint = hashString(`ofx:${result.version}`);

    return {
      format: 'ofx',
      headers: [],
      sampleRows: [],
      headerFingerprint: fingerprint,
      // OFX needs no column mapping — the format already says what each field is,
      // so the wizard skips straight from account selection to preview.
      confidence: { postedDate: 1, description: 1, amount: 1 },
      accounts: result.statements.map(accountInfo),
      proposedProfile: {
        name: file.name.replace(/\.[^.]+$/, ''),
        format: 'ofx',
        headerFingerprint: fingerprint,
        hasHeader: false,
        columns: { postedDate: 'DTPOSTED', description: 'NAME' },
        amount: { kind: 'single', amountColumn: 'TRNAMT', negateAll: false },
        dateFormat: 'yyyyMMdd',
      },
    };
  }

  async pull(req: PullRequest): Promise<PullResult> {
    const payload = req.payload;
    if (!payload) throw new Error('The OFX provider needs a file to import.');

    const result = parseOfx(await payload.file.arrayBuffer());
    const errors: PullResult['errors'] = result.errors.map((e) => ({ message: e.message }));

    // A file may hold several accounts. The wizard resolves which statement maps
    // to which local account and passes the choice through the profile name.
    const selected = payload.profile.defaultAccountId
      ? result.statements
      : result.statements;

    const drafts = selected.flatMap(toDrafts);
    const dates = drafts.map((d) => d.postedDate).sort();

    return {
      drafts,
      errors,
      accounts: result.statements.map(accountInfo),
      dateRange: dates.length > 0 ? { from: dates[0]!, to: dates.at(-1)! } : undefined,
    };
  }
}

export const ofxProvider = new OfxFileProvider();
