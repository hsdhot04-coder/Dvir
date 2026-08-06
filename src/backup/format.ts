import type {
  Account,
  Alert,
  Budget,
  BudgetPeriod,
  CategorizationRule,
  Category,
  ImportBatch,
  ImportProfile,
  RecurringSeries,
  Settings,
  Transaction,
} from '@/domain/types';

export const BACKUP_FORMAT = 'expense-tracker-backup';

export interface BackupData {
  accounts: Account[];
  categories: Category[];
  transactions: Transaction[];
  rules: CategorizationRule[];
  budgets: Budget[];
  budgetPeriods: BudgetPeriod[];
  recurring: RecurringSeries[];
  importProfiles: ImportProfile[];
  importBatches: ImportBatch[];
  alerts: Alert[];
  settings: Settings[];
}

export interface BackupFile {
  format: typeof BACKUP_FORMAT;
  /** Mirrors the Dexie schema version, so a future build can migrate this file. */
  schemaVersion: number;
  appVersion: string;
  exportedAt: number;
  counts: Record<keyof BackupData, number>;
  /** Cheap integrity check against truncated or hand-edited files. */
  checksum: string;
  data: BackupData;
}

export const BACKUP_TABLES: Array<keyof BackupData> = [
  'accounts',
  'categories',
  'transactions',
  'rules',
  'budgets',
  'budgetPeriods',
  'recurring',
  'importProfiles',
  'importBatches',
  'alerts',
  'settings',
];

export type ValidationResult =
  | { ok: true; file: BackupFile }
  | { ok: false; error: string };

/**
 * Validate a parsed backup file.
 *
 * Deliberately hand-written rather than schema-library driven: this is the one
 * place untrusted JSON enters the app, and the failure messages need to tell the
 * user something actionable rather than surface a library's path expression.
 */
/**
 * @param verifyChecksum accepts a file whose digest matches ANY scheme this app
 *   has ever written. Passing a single "compute the digest" function instead
 *   would silently reject every backup taken before a digest change — and in a
 *   local-only app, that file may be the sole copy of the data.
 */
export function validateBackup(
  parsed: unknown,
  currentSchemaVersion: number,
  verifyChecksum: (data: BackupData, expected: string) => boolean,
): ValidationResult {
  if (typeof parsed !== 'object' || parsed === null) {
    return { ok: false, error: 'That file is not a backup — it does not contain a JSON object.' };
  }
  const file = parsed as Partial<BackupFile>;

  if (file.format !== BACKUP_FORMAT) {
    return {
      ok: false,
      error: 'That file was not created by this app. Look for a file named expense-backup-….json.',
    };
  }
  if (typeof file.schemaVersion !== 'number') {
    return { ok: false, error: 'The backup is missing its schema version and cannot be read.' };
  }
  if (file.schemaVersion > currentSchemaVersion) {
    return {
      ok: false,
      error: `This backup was made by a newer version of the app (schema ${file.schemaVersion}, this app reads up to ${currentSchemaVersion}). Update the app first — importing it now could lose data.`,
    };
  }
  if (typeof file.data !== 'object' || file.data === null) {
    return { ok: false, error: 'The backup contains no data section.' };
  }

  const data = file.data as Partial<BackupData>;
  for (const table of BACKUP_TABLES) {
    const rows = data[table];
    if (rows === undefined) {
      // Tolerated: a backup from an older schema simply will not have newer tables.
      (data as Record<string, unknown>)[table] = [];
      continue;
    }
    if (!Array.isArray(rows)) {
      return { ok: false, error: `The backup's "${table}" section is malformed.` };
    }
  }

  const complete = data as BackupData;
  if (typeof file.checksum === 'string' && file.checksum !== '') {
    if (!verifyChecksum(complete, file.checksum)) {
      return {
        ok: false,
        error:
          'The backup failed its integrity check — it looks truncated or edited. Try a different backup file.',
      };
    }
  }

  return {
    ok: true,
    file: {
      format: BACKUP_FORMAT,
      schemaVersion: file.schemaVersion,
      appVersion: file.appVersion ?? 'unknown',
      exportedAt: file.exportedAt ?? 0,
      counts: file.counts ?? countRows(complete),
      checksum: file.checksum ?? '',
      data: complete,
    },
  };
}

export function countRows(data: BackupData): Record<keyof BackupData, number> {
  const out = {} as Record<keyof BackupData, number>;
  for (const table of BACKUP_TABLES) out[table] = data[table].length;
  return out;
}

/**
 * Migrate a backup forward to the current schema.
 *
 * Each step is a pure function from version N to N+1. There are none yet, but
 * the chain exists so the first schema change has an obvious place to land.
 */
const MIGRATIONS: Record<number, (data: BackupData) => BackupData> = {};

export function migrateBackup(file: BackupFile, targetVersion: number): BackupData {
  let data = file.data;
  for (let v = file.schemaVersion; v < targetVersion; v++) {
    const step = MIGRATIONS[v];
    if (step) data = step(data);
  }
  return data;
}
