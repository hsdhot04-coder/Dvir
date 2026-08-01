import { useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Download, HardDrive, ShieldAlert, Upload } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Card, EmptyState, SectionTitle } from '@/components/ui/misc';
import { Select, TextInput } from '@/components/ui/Field';
import { Sheet } from '@/components/ui/Sheet';
import { useAccounts, useCategories, useSettings } from '@/hooks/useAppData';
import * as settingsRepo from '@/db/repositories/settings';
import * as accountsRepo from '@/db/repositories/accounts';
import * as categoriesRepo from '@/db/repositories/categories';
import * as rulesRepo from '@/db/repositories/rules';
import { downloadBackup, restoreBackup } from '@/backup/backup';
import { reapplyRules } from '@/services/categorize';
import { loadSampleData } from '@/services/sampleData';
import { db } from '@/db/db';
import { applyTheme, currentTheme, type Theme } from '@/lib/theme';
import { useUiStore } from '@/stores/uiStore';
import { formatMoney } from '@/domain/money';
import { CATEGORY_ICON_NAMES } from '@/components/icons';

export default function SettingsPage() {
  const settings = useSettings();
  const accounts = useAccounts();
  const categories = useCategories();
  const toast = useUiStore((s) => s.toast);
  const fileRef = useRef<HTMLInputElement>(null);

  const [theme, setTheme] = useState<Theme>(currentTheme());
  const [restoreFile, setRestoreFile] = useState<File | null>(null);
  const [storage, setStorage] = useState<{ usage: number; quota: number; persisted: boolean } | null>(
    null,
  );

  const rules = useLiveQuery(() => rulesRepo.list(), [], undefined);
  const daysSince = settings ? settingsRepo.daysSinceExport(settings) : null;

  async function checkStorage() {
    if (!navigator.storage?.estimate) return;
    const estimate = await navigator.storage.estimate();
    const persisted = (await navigator.storage.persisted?.()) ?? false;
    setStorage({ usage: estimate.usage ?? 0, quota: estimate.quota ?? 0, persisted });
  }

  async function requestPersistence() {
    const granted = (await navigator.storage?.persist?.()) ?? false;
    await settingsRepo.update({ storagePersistedGranted: granted });
    toast(
      granted
        ? 'This browser will now try to keep your data even under storage pressure.'
        : 'The browser declined for now. Installing the app to your home screen usually makes it grant this.',
      granted ? 'success' : 'info',
    );
    void checkStorage();
  }

  return (
    <div className="flex flex-col gap-5">
      <h1 className="text-xl font-semibold">Settings</h1>

      {/* --- The honest warning, first, because it matters most --- */}
      <Card className="border-[var(--color-warn)]/40 bg-[var(--color-warn)]/10">
        <div className="flex gap-3">
          <ShieldAlert size={18} className="mt-0.5 shrink-0 text-[var(--color-warn)]" aria-hidden />
          <div className="text-sm">
            <p className="mb-1 font-medium">Your data lives only in this browser, on this device.</p>
            <p className="mb-2 text-[var(--color-ink-2)]">
              Nothing is uploaded anywhere, which is the point — but it also means there is no copy
              if this browser loses it. Clearing site data wipes it. Safari deletes storage for sites
              you have not opened in a while unless the app is installed to your home screen. It is
              also stored unencrypted, so anyone with your unlocked device can read it.
            </p>
            <p className="text-[var(--color-ink-2)]">
              <strong>Export a backup regularly.</strong>
              {daysSince !== null
                ? ` Your last one was ${daysSince} day${daysSince === 1 ? '' : 's'} ago.`
                : ' You have not made one yet.'}
            </p>
          </div>
        </div>
      </Card>

      <section>
        <SectionTitle>Backup</SectionTitle>
        <Card className="flex flex-col gap-3">
          <div className="flex flex-wrap gap-2">
            <Button
              onClick={async () => {
                await downloadBackup();
                toast('Backup downloaded', 'success');
              }}
            >
              <Download size={16} aria-hidden /> Export a backup
            </Button>
            <input
              ref={fileRef}
              type="file"
              accept=".json,application/json"
              className="sr-only"
              onChange={(e) => {
                const picked = e.target.files?.[0];
                if (picked) setRestoreFile(picked);
                e.target.value = '';
              }}
            />
            <Button variant="secondary" onClick={() => fileRef.current?.click()}>
              <Upload size={16} aria-hidden /> Restore from a backup
            </Button>
          </div>
          <p className="text-xs text-[var(--color-ink-3)]">
            The export is a plain JSON file containing everything — transactions, categories, rules,
            budgets and import profiles. Keep it somewhere you trust; it is not encrypted.
          </p>
        </Card>
      </section>

      <section>
        <SectionTitle>Storage</SectionTitle>
        <Card className="flex flex-col gap-3">
          {storage ? (
            <div className="text-sm">
              <p className="flex items-center gap-2">
                <HardDrive size={16} aria-hidden className="text-[var(--color-ink-3)]" />
                Using {(storage.usage / 1024 / 1024).toFixed(1)} MB
                {storage.quota > 0 && ` of about ${(storage.quota / 1024 / 1024).toFixed(0)} MB available`}
              </p>
              <p className="mt-1 text-xs text-[var(--color-ink-2)]">
                {storage.persisted
                  ? 'This browser has marked your data as persistent, so it will not be evicted to reclaim space.'
                  : 'Your data is not marked persistent, so the browser may evict it under storage pressure.'}
              </p>
            </div>
          ) : (
            <Button variant="secondary" size="sm" onClick={() => void checkStorage()}>
              Check storage usage
            </Button>
          )}
          <Button variant="secondary" size="sm" onClick={() => void requestPersistence()}>
            Ask the browser to keep this data
          </Button>
        </Card>
      </section>

      <section>
        <SectionTitle>Appearance</SectionTitle>
        <Card>
          <Select
            label="Theme"
            value={theme}
            onChange={(e) => {
              const next = e.target.value as Theme;
              setTheme(next);
              applyTheme(next);
            }}
          >
            <option value="system">Match my device</option>
            <option value="light">Light</option>
            <option value="dark">Dark</option>
          </Select>
        </Card>
      </section>

      <section>
        <SectionTitle>Accounts</SectionTitle>
        <Card className="p-0">
          <ul className="divide-y divide-[var(--color-line)]">
            {(accounts ?? []).map((a) => (
              <li key={a.id} className="flex items-center gap-3 px-4 py-3">
                <div className="min-w-0 grow">
                  <p className="truncate text-sm font-medium">
                    {a.name}
                    {a.archived && ' (archived)'}
                  </p>
                  <p className="text-xs text-[var(--color-ink-3)]">
                    {a.type}
                    {a.mask && ` ••${a.mask}`}
                    {a.balanceMinor !== undefined && ` · ${formatMoney(a.balanceMinor)}`}
                  </p>
                </div>
                <label className="flex shrink-0 items-center gap-1.5 text-xs">
                  <input
                    type="checkbox"
                    checked={a.invertAmounts ?? false}
                    onChange={(e) => void accountsRepo.update(a.id, { invertAmounts: e.target.checked })}
                    className="h-4 w-4"
                  />
                  Flip signs
                </label>
              </li>
            ))}
          </ul>
        </Card>
        <p className="mt-1.5 px-1 text-xs text-[var(--color-ink-3)]">
          Turn on “flip signs” for a card whose export records purchases as positive numbers.
        </p>
      </section>

      <section>
        <SectionTitle>Categorization rules ({rules?.length ?? 0})</SectionTitle>
        <Card className="flex flex-col gap-3">
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={async () => {
                await rulesRepo.ensureSeedRules();
                toast('Starter rules installed', 'success');
              }}
            >
              Install starter rules
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={async () => {
                const result = await reapplyRules();
                toast(
                  `Re-applied rules: ${result.changed} changed, ${result.skippedUserAssigned} left alone`,
                  'success',
                );
              }}
            >
              Re-apply to all transactions
            </Button>
          </div>
          <p className="text-xs text-[var(--color-ink-3)]">
            Re-applying never touches a category you set by hand.
          </p>

          {rules && rules.length > 0 && (
            <ul className="max-h-64 overflow-y-auto divide-y divide-[var(--color-line)] text-sm">
              {rules.map((r) => {
                const category = categories?.find((c) => c.id === r.categoryId);
                return (
                  <li key={r.id} className="flex items-center gap-2 py-2">
                    <div className="min-w-0 grow">
                      <p className="truncate font-mono text-xs">{r.value}</p>
                      <p className="text-xs text-[var(--color-ink-3)]">
                        {r.matchType} → {category?.name ?? '?'} · {r.source} · matched {r.matchCount}×
                      </p>
                    </div>
                    <Button size="sm" variant="ghost" onClick={() => void rulesRepo.remove(r.id)}>
                      Delete
                    </Button>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      </section>

      <CategoryManager />

      <section>
        <SectionTitle>Try it out</SectionTitle>
        <Card className="flex flex-col gap-2">
          <Button
            variant="secondary"
            onClick={async () => {
              const n = await loadSampleData();
              toast(`Loaded ${n} sample transactions`, 'success');
            }}
          >
            Load sample data
          </Button>
          <p className="text-xs text-[var(--color-ink-3)]">
            Adds fourteen months of realistic made-up activity in a separate “Sample Checking”
            account, so you can see how the dashboard, budgets and recurring detection behave.
            Delete that account to remove it.
          </p>
        </Card>
      </section>

      <section>
        <SectionTitle>Danger zone</SectionTitle>
        <Card>
          <Button
            variant="danger"
            onClick={async () => {
              const count = await db.transactions.count();
              if (
                !window.confirm(
                  `Permanently delete all ${count} transactions and everything else in this app? Export a backup first — this cannot be undone.`,
                )
              ) {
                return;
              }
              await db.delete();
              window.location.reload();
            }}
          >
            Erase everything
          </Button>
        </Card>
      </section>

      <RestoreSheet file={restoreFile} onClose={() => setRestoreFile(null)} />
    </div>
  );
}

function CategoryManager() {
  const categories = useCategories();
  const toast = useUiStore((s) => s.toast);
  const [name, setName] = useState('');
  const [icon, setIcon] = useState(CATEGORY_ICON_NAMES[0] ?? 'ShoppingBag');

  return (
    <section>
      <SectionTitle>Categories</SectionTitle>
      <Card className="flex flex-col gap-3">
        <div className="flex flex-wrap items-end gap-2">
          <TextInput
            label="New category"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Hobbies"
            className="grow"
          />
          <Select label="Icon" value={icon} onChange={(e) => setIcon(e.target.value)} className="w-40">
            {CATEGORY_ICON_NAMES.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </Select>
          <Button
            disabled={name.trim() === ''}
            onClick={async () => {
              await categoriesRepo.create({ name, icon });
              setName('');
              toast('Category added', 'success');
            }}
          >
            Add
          </Button>
        </div>

        <ul className="max-h-72 overflow-y-auto divide-y divide-[var(--color-line)] text-sm">
          {(categories ?? []).map((c) => (
            <li key={c.id} className="flex items-center gap-2 py-2">
              <span
                aria-hidden
                className="h-3 w-3 shrink-0 rounded-full"
                style={{ backgroundColor: c.color }}
              />
              <span className="min-w-0 grow truncate">
                {c.parentId ? '↳ ' : ''}
                {c.name}
                {c.archived && ' (archived)'}
              </span>
              <input
                type="color"
                value={c.color}
                aria-label={`Colour for ${c.name}`}
                onChange={(e) => void categoriesRepo.update(c.id, { color: e.target.value })}
                className="h-7 w-8 shrink-0 rounded border border-[var(--color-line)] bg-transparent"
              />
              {!c.isSystem && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={async () => {
                    const outcome = await categoriesRepo.remove(c.id);
                    toast(
                      outcome === 'archived'
                        ? 'In use, so it was archived rather than deleted'
                        : 'Category deleted',
                      'info',
                    );
                  }}
                >
                  Remove
                </Button>
              )}
            </li>
          ))}
        </ul>
      </Card>
    </section>
  );
}

function RestoreSheet({ file, onClose }: { file: File | null; onClose: () => void }) {
  const toast = useUiStore((s) => s.toast);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(mode: 'merge' | 'replace') {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const text = await file.text();
      const result = await restoreBackup(text, mode);
      toast(
        mode === 'replace'
          ? `Restored ${result.added} records`
          : `Merged: ${result.added} added, ${result.skipped} already present`,
        'success',
      );
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not restore that file.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet open={file !== null} onClose={onClose} title="Restore a backup">
      {!file ? (
        <EmptyState title="No file chosen" />
      ) : (
        <div className="flex flex-col gap-4 text-sm">
          <p className="text-[var(--color-ink-2)]">
            {file.name} · {(file.size / 1024).toFixed(0)} KB
          </p>

          {error && (
            <p className="rounded-xl border border-[var(--color-spend)]/40 bg-[var(--color-spend)]/10 p-3">
              {error}
            </p>
          )}

          <div className="flex flex-col gap-2">
            <Button size="lg" disabled={busy} onClick={() => void run('merge')}>
              Merge into what is here
            </Button>
            <p className="text-xs text-[var(--color-ink-3)]">
              Adds anything missing and leaves existing records alone. Safe on a device that already
              has data.
            </p>
            <Button size="lg" variant="danger" disabled={busy} onClick={() => void run('replace')}>
              Replace everything
            </Button>
            <p className="text-xs text-[var(--color-ink-3)]">
              Erases what is here first. Use this when moving to a new device.
            </p>
          </div>
        </div>
      )}
    </Sheet>
  );
}
