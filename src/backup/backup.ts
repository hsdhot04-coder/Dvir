import { clearAllData, db as defaultDb, SCHEMA_VERSION, type ExpenseDb } from '@/db/db';
import { hashString } from '@/lib/hash';
import { now } from '@/lib/id';
import * as settingsRepo from '@/db/repositories/settings';
import {
  BACKUP_FORMAT,
  BACKUP_TABLES,
  countRows,
  migrateBackup,
  validateBackup,
  type BackupData,
  type BackupFile,
} from './format';

const APP_VERSION = '0.1.0';

/**
 * Field separator for the digest. A NUL can never occur inside JSON text, so it
 * cannot be confused with row content. Written as an escape because a literal
 * control character in source is invisible in every editor.
 */
const CHECKSUM_SEP = '\u0000';

/** Separator for composite in-memory lookup keys. Same reasoning as above. */
const KEY_SEP = '\u0000';

/**
 * Integrity digest over a backup's contents.
 *
 * Stable across key ordering because every row goes through the same
 * sorted-key serialiser.
 *
 * EMPTY TABLES ARE SKIPPED, and that is not an optimisation — it is what keeps
 * the format forward-compatible. `validateBackup` back-fills tables a file does
 * not contain with `[]`, then recomputes this digest over the CURRENT table
 * list. If an empty table still contributed its name, shipping any new store
 * would change the digest of every previously-taken backup, and every one of
 * them would fail its integrity check on restore — unrecoverably, in an app
 * whose only copy of that data is the file.
 */
function checksum(data: BackupData): string {
  const parts: string[] = [];
  for (const table of BACKUP_TABLES) {
    const rows = data[table];
    if (rows.length === 0) continue;
    parts.push(table);
    for (const row of rows) parts.push(stableStringify(row));
  }
  return hashString(parts.join(CHECKSUM_SEP));
}

/**
 * The original digest, which included every table name whether or not it held
 * rows.
 *
 * Kept verbatim and forever: backups written before the fix above computed
 * their checksum this way, and refusing them would destroy the only copy of
 * that data. Never "clean this up".
 */
function legacyChecksum(data: BackupData): string {
  const parts: string[] = [];
  for (const table of BACKUP_TABLES) {
    parts.push(table);
    for (const row of data[table]) parts.push(stableStringify(row));
  }
  return hashString(parts.join(CHECKSUM_SEP));
}

/** Accept a file whose digest matches either the current or the original scheme. */
function verifyChecksum(data: BackupData, expected: string): boolean {
  if (expected === '') return true;
  return checksum(data) === expected || legacyChecksum(data) === expected;
}

/**
 * Deterministic serialisation for the digest.
 *
 * Keys whose value is `undefined` are OMITTED, exactly as JSON.stringify omits
 * them. This is not a detail — the digest is computed over the in-memory object
 * at export time and over the PARSED object at restore time. An optional field
 * that is present-but-undefined in memory simply does not exist after a round
 * trip through JSON, so treating it as `null` on one side and absent on the
 * other makes the two digests disagree for any record with an unset optional
 * field. Since almost every Transaction has one, that made real backups fail
 * their own integrity check and refuse to restore.
 */
function stableStringify(value: unknown): string {
  if (value === undefined) return 'null';
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj)
    .filter((k) => obj[k] !== undefined)
    .sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`).join(',')}}`;
}

export async function readAll(database: ExpenseDb = defaultDb): Promise<BackupData> {
  const [
    accounts,
    categories,
    transactions,
    rules,
    budgets,
    budgetPeriods,
    recurring,
    importProfiles,
    importBatches,
    alerts,
    settings,
    balanceSnapshots,
    goals,
    holdings,
  ] = await Promise.all([
    database.accounts.toArray(),
    database.categories.toArray(),
    database.transactions.toArray(),
    database.rules.toArray(),
    database.budgets.toArray(),
    database.budgetPeriods.toArray(),
    database.recurring.toArray(),
    database.importProfiles.toArray(),
    database.importBatches.toArray(),
    database.alerts.toArray(),
    database.settings.toArray(),
    database.balanceSnapshots.toArray(),
    database.goals.toArray(),
    database.holdings.toArray(),
  ]);
  return {
    accounts,
    categories,
    transactions,
    rules,
    budgets,
    budgetPeriods,
    recurring,
    importProfiles,
    importBatches,
    alerts,
    settings,
    balanceSnapshots,
    goals,
    holdings,
  };
}

export async function buildBackup(database: ExpenseDb = defaultDb): Promise<BackupFile> {
  const data = await readAll(database);
  return {
    format: BACKUP_FORMAT,
    schemaVersion: SCHEMA_VERSION,
    appVersion: APP_VERSION,
    exportedAt: now(),
    counts: countRows(data),
    checksum: checksum(data),
    data,
  };
}

export async function exportToJson(database: ExpenseDb = defaultDb): Promise<string> {
  return JSON.stringify(await buildBackup(database), null, 2);
}

export function backupFileName(at = new Date()): string {
  const y = at.getFullYear();
  const m = String(at.getMonth() + 1).padStart(2, '0');
  const d = String(at.getDate()).padStart(2, '0');
  return `expense-backup-${y}-${m}-${d}.json`;
}

/** Trigger a download of the backup and record that one was taken. */
export async function downloadBackup(database: ExpenseDb = defaultDb): Promise<void> {
  const json = await exportToJson(database);
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = backupFileName();
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Revoke on the next tick — revoking synchronously can cancel the download
  // in some browsers.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  await settingsRepo.markExported(database);
}

export type RestoreMode = 'replace' | 'merge';

export interface RestoreResult {
  mode: RestoreMode;
  added: number;
  updated: number;
  skipped: number;
  counts: Record<string, number>;
}

/**
 * Restore a backup.
 *
 * 'replace' wipes everything first — the "moving to a new device" path.
 * 'merge' keeps what is here and adds what is missing, matching first on primary
 * key and then, for transactions, on the account-scoped dedup key so the same
 * charge restored from two overlapping backups does not double up.
 */
export async function restoreBackup(
  json: string,
  mode: RestoreMode,
  database: ExpenseDb = defaultDb,
): Promise<RestoreResult> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    throw new Error('That file is not valid JSON.');
  }

  const validation = validateBackup(parsed, SCHEMA_VERSION, verifyChecksum);
  if (!validation.ok) throw new Error(validation.error);

  const data = migrateBackup(validation.file, SCHEMA_VERSION);

  if (mode === 'replace') {
    await clearAllData(database);
    await database.transaction('rw', database.tables, async () => {
      for (const table of BACKUP_TABLES) {
        const rows = data[table];
        if (rows.length > 0) await database.table(table).bulkPut(rows);
      }
    });
    return {
      mode,
      added: countTotal(data),
      updated: 0,
      skipped: 0,
      counts: countRows(data),
    };
  }

  let added = 0;
  let updated = 0;
  let skipped = 0;

  await database.transaction('rw', database.tables, async () => {
    for (const table of BACKUP_TABLES) {
      const rows = data[table];
      if (rows.length === 0) continue;

      if (table === 'transactions') {
        const existing = await database.transactions.toArray();
        const byId = new Set(existing.map((t) => t.id));
        const byDedup = new Set(existing.map((t) => `${t.accountId}${KEY_SEP}${t.dedupKey}`));
        const toAdd = [];
        for (const row of data.transactions) {
          if (byId.has(row.id)) {
            skipped++;
            continue;
          }
          const key = `${row.accountId}${KEY_SEP}${row.dedupKey}`;
          if (byDedup.has(key)) {
            skipped++;
            continue;
          }
          byDedup.add(key);
          toAdd.push(row);
        }
        if (toAdd.length > 0) await database.transactions.bulkPut(toAdd);
        added += toAdd.length;
        continue;
      }

      const target = database.table(table);
      const keys = new Set((await target.toCollection().primaryKeys()) as string[]);
      const toAdd = rows.filter((r) => !keys.has(idOf(r)));
      const overlap = rows.length - toAdd.length;
      if (toAdd.length > 0) await target.bulkPut(toAdd);
      added += toAdd.length;
      updated += 0;
      skipped += overlap;
    }
  });

  return { mode, added, updated, skipped, counts: countRows(data) };
}

function idOf(row: unknown): string {
  return String((row as { id?: unknown }).id ?? '');
}

function countTotal(data: BackupData): number {
  return BACKUP_TABLES.reduce((sum, t) => sum + data[t].length, 0);
}
