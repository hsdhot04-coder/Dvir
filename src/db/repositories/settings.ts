import { db as defaultDb, type ExpenseDb } from '../db';
import type { Settings } from '@/domain/types';
import { buildDefaultSettings } from '../seed';
import { now } from '@/lib/id';

/**
 * Read settings, falling back to defaults for a database that has not been
 * seeded yet.
 *
 * Deliberately does NOT write the defaults back. This is called from inside
 * useLiveQuery, and Dexie runs those callbacks in a read-only transaction — a
 * write here throws ReadOnlyError and takes the whole screen down. Persisting
 * the defaults is ensureSeeded's job.
 */
export async function get(database: ExpenseDb = defaultDb): Promise<Settings> {
  const existing = await database.settings.get('singleton');
  return existing ?? buildDefaultSettings();
}

export async function update(
  changes: Partial<Omit<Settings, 'id'>>,
  database: ExpenseDb = defaultDb,
): Promise<Settings> {
  const current = await get(database);
  const next: Settings = { ...current, ...changes, id: 'singleton', updatedAt: now() };
  await database.settings.put(next);
  return next;
}

export async function markExported(database: ExpenseDb = defaultDb): Promise<void> {
  await update({ lastExportAt: now() }, database);
}

/** Days since the last backup, or null if there has never been one. */
export function daysSinceExport(settings: Settings, at = now()): number | null {
  if (!settings.lastExportAt) return null;
  return Math.floor((at - settings.lastExportAt) / 86_400_000);
}
