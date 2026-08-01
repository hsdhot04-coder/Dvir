/**
 * The transaction-provider interface.
 *
 * The split that matters: a provider owns *acquisition and raw-to-draft
 * normalisation*; the app owns *dedup, categorisation and commit*. A file import
 * and an API sync differ only in how they obtain raw records, so both end at the
 * same place — an array of TransactionDraft fed into one shared pipeline.
 *
 * Providers never write to the database. That is what makes adding a new source
 * a matter of adding a file, not of touching the import logic.
 */

import type {
  AccountType,
  ImportProfile,
  IsoDate,
  Minor,
  SourceFormat,
  Uuid,
} from '@/domain/types';

/** What the pipeline consumes: provider-agnostic, pre-dedup, pre-categorisation. */
export interface TransactionDraft {
  /** Stable per-transaction id from the source (OFX FITID, Plaid id), if any. */
  externalId?: string;
  postedDate: IsoDate;
  transactionDate?: IsoDate;
  /** Signed minor units, negative = outflow. */
  amountMinor: Minor;
  currency: string;
  descriptionRaw: string;
  memo?: string;
  pending?: boolean;
  checkNumber?: string;
  /** The source's own category, if it supplies one. Advisory only. */
  categoryHint?: string;
  /** The whole source record, kept for debugging and future re-normalisation. */
  raw: Record<string, unknown>;
}

export interface ProviderAccountInfo {
  externalId: string;
  name: string;
  type: AccountType;
  mask?: string;
  currency: string;
  balanceMinor?: Minor;
  balanceAsOf?: IsoDate;
}

export interface ProviderCapabilities {
  /** 'file' needs a user-supplied payload each time; 'sync' can run on a schedule. */
  mode: 'file' | 'sync';
  /** Provider emits stable per-transaction ids suitable as the primary dedup key. */
  stableIds: boolean;
  discoversAccounts: boolean;
  supportsBalances: boolean;
  supportsPending: boolean;
  supportsIncrementalSync: boolean;
  /** Needs a network round trip, and therefore a server component. */
  requiresNetwork: boolean;
  acceptsFileTypes?: string[];
}

export interface ProviderPayload {
  file: File;
  /** Resolved by the mapping step before pull() is called. */
  profile: ImportProfile;
  accountId: Uuid;
}

export interface PullRequest {
  payload?: ProviderPayload;
  /** Sync providers: opaque cursor from the previous pull. */
  cursor?: string;
  from?: IsoDate;
  to?: IsoDate;
  signal?: AbortSignal;
  onProgress?: (done: number, total?: number) => void;
}

export interface PullError {
  row?: number;
  message: string;
  raw?: unknown;
}

export interface PullResult {
  drafts: TransactionDraft[];
  accounts?: ProviderAccountInfo[];
  /**
   * Rows that could not be parsed. Surfaced in the import summary and never
   * silently dropped: a swallowed row makes every total wrong with nothing in
   * the app able to detect it.
   */
  errors: PullError[];
  nextCursor?: string;
  /**
   * Transactions the source says were removed. File providers never populate
   * this; the field exists now so that adding Plaid's /transactions/sync
   * removals later is not a breaking change to this type.
   */
  removedExternalIds?: string[];
  dateRange?: { from: IsoDate; to: IsoDate };
}

/** Per-field detection confidence, so the mapping UI can flag what it guessed at. */
export type FieldConfidence = Record<string, number>;

export interface InspectResult {
  format: SourceFormat;
  headers: string[];
  sampleRows: Array<Record<string, string>>;
  headerFingerprint: string;
  /** Best guess; the mapping UI pre-fills from this. */
  proposedProfile: Omit<ImportProfile, 'id' | 'createdAt' | 'useCount'>;
  confidence: FieldConfidence;
  /** Set when a saved profile's fingerprint matched exactly. */
  matchedProfileId?: Uuid;
  /** Accounts the file describes, when the format is self-describing. */
  accounts?: ProviderAccountInfo[];
  /**
   * True when the date layout is genuinely ambiguous (every sampled day <= 12,
   * so MM/dd and dd/MM are indistinguishable). The UI must force a choice
   * rather than let a silent guess reorder someone's year.
   */
  dateFormatAmbiguous?: boolean;
  dateFormatCandidates?: string[];
}

export interface TransactionProvider {
  readonly id: string;
  readonly displayName: string;
  readonly capabilities: ProviderCapabilities;

  /** File providers: inspect a file and propose a mapping. */
  inspect?(file: File): Promise<InspectResult>;

  /** The one method the pipeline calls. */
  pull(req: PullRequest): Promise<PullResult>;

  /** Sync providers only. */
  connect?(): Promise<{ providerAccountIds: string[] }>;
  disconnect?(): Promise<void>;
  isConnected?(): Promise<boolean>;
}
