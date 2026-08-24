import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { AlertTriangle } from 'lucide-react';
import * as settingsRepo from '@/db/repositories/settings';
import { db } from '@/db/db';

/**
 * Backup reminder.
 *
 * Browser storage is evictable — Safari clears script-writable storage for
 * sites without frequent interaction after 7 days unless the app is installed
 * to the home screen, and "clear browsing data" wipes it everywhere with no
 * recovery. This nag is the honest counterweight to a local-only design.
 */
export function BackupNudge() {
  const state = useLiveQuery(async () => {
    const settings = await settingsRepo.get();
    const inspectionCount = await db.inspections.count();
    return { settings, inspectionCount };
  }, []);

  if (!state || state.inspectionCount === 0) return null;

  const days = settingsRepo.daysSinceExport(state.settings);
  const overdue =
    days === null ? state.inspectionCount >= 10 : days >= state.settings.exportReminderDays;
  if (!overdue) return null;

  return (
    <div className="mx-4 mt-3 flex items-start gap-3 rounded-xl border border-[var(--color-warn)]/40 bg-[var(--color-warn)]/10 px-3 py-2.5 text-sm">
      <AlertTriangle size={18} className="mt-0.5 shrink-0 text-[var(--color-warn)]" aria-hidden />
      <p className="text-[var(--color-ink-2)]">
        {days === null
          ? 'You have never backed up. This data lives only in this browser on this device.'
          : `Last backup was ${days} days ago.`}{' '}
        <Link to="/settings" className="font-medium text-[var(--color-brand-ink)] underline">
          Export a backup
        </Link>
      </p>
    </div>
  );
}
