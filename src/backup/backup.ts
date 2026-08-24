import { clearAllData, db as defaultDb, SCHEMA_VERSION, type DvirDb } from '@/db/db';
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

function verifyChecksum(data: BackupData, expected: string): boolean {
  if (expected === '') return true;
  return checksum(data) === expected;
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
 * field — and almost every Inspection has one.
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

export async function readAll(database: DvirDb = defaultDb): Promise<BackupData> {
  const [vehicles, inspections, tickets, settings] = await Promise.all([
    database.vehicles.toArray(),
    database.inspections.toArray(),
    database.tickets.toArray(),
    database.settings.toArray(),
  ]);
  return { vehicles, inspections, tickets, settings };
}

export async function buildBackup(database: DvirDb = defaultDb): Promise<BackupFile> {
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

export async function exportToJson(database: DvirDb = defaultDb): Promise<string> {
  return JSON.stringify(await buildBackup(database), null, 2);
}

export function backupFileName(at = new Date()): string {
  const y = at.getFullYear();
  const m = String(at.getMonth() + 1).padStart(2, '0');
  const d = String(at.getDate()).padStart(2, '0');
  return `dvir-backup-${y}-${m}-${d}.json`;
}

/** Trigger a download of the backup and record that one was taken. */
export async function downloadBackup(database: DvirDb = defaultDb): Promise<void> {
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
  skipped: number;
  counts: Record<string, number>;
}

/**
 * Restore a backup.
 *
 * 'replace' wipes everything first — the "moving to a new device" path.
 * 'merge' keeps what is here and adds rows whose primary key is missing —
 * the "bring the driver's phone data into the shop laptop" path. Inspections
 * and tickets are immutable-once-written, so key-match merging cannot lose an
 * edit; the one mutable singleton (settings) keeps the local copy on merge.
 */
export async function restoreBackup(
  json: string,
  mode: RestoreMode,
  database: DvirDb = defaultDb,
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
    return { mode, added: countTotal(data), skipped: 0, counts: countRows(data) };
  }

  let added = 0;
  let skipped = 0;

  await database.transaction('rw', database.tables, async () => {
    for (const table of BACKUP_TABLES) {
      const rows = data[table];
      if (rows.length === 0) continue;

      const target = database.table(table);
      const keys = new Set((await target.toCollection().primaryKeys()) as string[]);
      const toAdd = rows.filter((r) => !keys.has(idOf(r)));
      if (toAdd.length > 0) await target.bulkPut(toAdd);
      added += toAdd.length;
      skipped += rows.length - toAdd.length;
    }
  });

  return { mode, added, skipped, counts: countRows(data) };
}

function idOf(row: unknown): string {
  return String((row as { id?: unknown }).id ?? '');
}

function countTotal(data: BackupData): number {
  return BACKUP_TABLES.reduce((sum, t) => sum + data[t].length, 0);
}
