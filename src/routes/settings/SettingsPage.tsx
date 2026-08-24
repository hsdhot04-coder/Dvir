import { useRef, useState } from 'react';
import { Download, Upload } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Select, TextInput } from '@/components/ui/Field';
import { Card, SectionTitle } from '@/components/ui/misc';
import { useInspectionCount, useSettings } from '@/hooks/useAppData';
import { useUiStore } from '@/stores/uiStore';
import * as settingsRepo from '@/db/repositories/settings';
import { clearAllData } from '@/db/db';
import { ensureSeeded } from '@/db/seed';
import { loadDemoData } from '@/db/demoData';
import { downloadBackup, restoreBackup, type RestoreMode } from '@/backup/backup';
import { applyTheme, type Theme } from '@/lib/theme';
import { formatMillis } from '@/domain/dates';

export default function SettingsPage() {
  const settings = useSettings();
  const inspectionCount = useInspectionCount();
  const toast = useUiStore((s) => s.toast);
  const fileRef = useRef<HTMLInputElement>(null);
  const [restoreMode, setRestoreMode] = useState<RestoreMode>('merge');
  const [confirmWipe, setConfirmWipe] = useState(false);

  if (!settings) return null;

  const saveName = (field: 'driverName' | 'mechanicName' | 'carrierName') =>
    async (e: React.FocusEvent<HTMLInputElement>) => {
      const value = e.target.value.trim();
      if ((settings[field] ?? '') === value) return;
      await settingsRepo.update({ [field]: value });
      toast('Saved.', 'success');
    };

  const changeTheme = async (theme: Theme) => {
    applyTheme(theme);
    await settingsRepo.update({ theme });
  };

  const exportBackup = async () => {
    try {
      await downloadBackup();
      toast('Backup downloaded.', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Export failed.', 'error');
    }
  };

  const importBackup = async (file: File) => {
    try {
      const result = await restoreBackup(await file.text(), restoreMode);
      toast(
        result.mode === 'replace'
          ? `Backup restored — ${result.added} records.`
          : `Backup merged — ${result.added} added, ${result.skipped} already here.`,
        'success',
      );
      await ensureSeeded();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'That file could not be restored.', 'error');
    }
  };

  const demo = async () => {
    await loadDemoData();
    toast('Demo data loaded — check Home, DVIRs and Tickets.', 'success');
  };

  const wipe = async () => {
    await clearAllData();
    await ensureSeeded();
    setConfirmWipe(false);
    toast('Everything was erased.', 'info');
  };

  return (
    <div className="flex flex-col gap-6">
      <header className="px-1">
        <h1 className="text-xl font-bold">Settings</h1>
      </header>

      <section>
        <SectionTitle>People</SectionTitle>
        <Card className="flex flex-col gap-4">
          <TextInput
            label="Driver name"
            hint="Prefills the driver signature on new DVIRs."
            defaultValue={settings.driverName}
            onBlur={saveName('driverName')}
            autoComplete="name"
          />
          <TextInput
            label="Mechanic name"
            hint="Prefills the mechanic signature on tickets."
            defaultValue={settings.mechanicName}
            onBlur={saveName('mechanicName')}
            autoComplete="name"
          />
          <TextInput
            label="Carrier (optional)"
            defaultValue={settings.carrierName ?? ''}
            onBlur={saveName('carrierName')}
          />
        </Card>
      </section>

      <section>
        <SectionTitle>Appearance</SectionTitle>
        <Card>
          <Select
            label="Theme"
            value={settings.theme}
            onChange={(e) => void changeTheme(e.target.value as Theme)}
          >
            <option value="system">Match device</option>
            <option value="light">Light</option>
            <option value="dark">Dark</option>
          </Select>
        </Card>
      </section>

      <section>
        <SectionTitle>Backup</SectionTitle>
        <Card className="flex flex-col gap-4">
          <p className="text-sm text-[var(--color-ink-2)]">
            All records live only in this browser on this device.{' '}
            {inspectionCount ?? 0} inspection{inspectionCount === 1 ? '' : 's'} stored
            {settings.lastExportAt
              ? ` · last backup ${formatMillis(settings.lastExportAt)}`
              : ' · never backed up'}
            .
          </p>
          <Button onClick={exportBackup}>
            <Download size={18} aria-hidden /> Export backup file
          </Button>
          <div className="flex flex-col gap-2">
            <Select
              label="When importing"
              value={restoreMode}
              onChange={(e) => setRestoreMode(e.target.value as RestoreMode)}
            >
              <option value="merge">Merge — keep what is here, add what is missing</option>
              <option value="replace">Replace — erase this device first</option>
            </Select>
            <Button variant="secondary" onClick={() => fileRef.current?.click()}>
              <Upload size={18} aria-hidden /> Import backup file
            </Button>
            <input
              ref={fileRef}
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void importBackup(file);
                e.target.value = '';
              }}
            />
          </div>
        </Card>
      </section>

      <section>
        <SectionTitle>Demo</SectionTitle>
        <Card className="flex flex-col gap-3">
          <p className="text-sm text-[var(--color-ink-2)]">
            Load a day of sample activity: a clean DVIR, an open repair ticket and a finished repair
            waiting for driver review.
          </p>
          <Button variant="secondary" onClick={demo}>
            Load demo data
          </Button>
        </Card>
      </section>

      <section>
        <SectionTitle>Danger zone</SectionTitle>
        <Card className="flex flex-col gap-3">
          {confirmWipe ? (
            <>
              <p className="text-sm font-medium text-[var(--color-spend)]">
                This erases every vehicle, DVIR and ticket on this device. There is no undo — export
                a backup first.
              </p>
              <div className="flex gap-2">
                <Button variant="danger" onClick={wipe}>
                  Yes, erase everything
                </Button>
                <Button variant="secondary" onClick={() => setConfirmWipe(false)}>
                  Cancel
                </Button>
              </div>
            </>
          ) : (
            <Button variant="secondary" onClick={() => setConfirmWipe(true)}>
              Erase all data…
            </Button>
          )}
        </Card>
      </section>
    </div>
  );
}
