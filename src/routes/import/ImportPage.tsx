import { useCallback, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { FileUp, Info, Undo2 } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Card, EmptyState, SectionTitle } from '@/components/ui/misc';
import { ImportWizard } from './ImportWizard';
import { db } from '@/db/db';
import { revertBatch } from '@/import/pipeline';
import { acceptedFileTypes } from '@/providers/registry';
import { formatIsoDate } from '@/domain/dates';
import { useUiStore } from '@/stores/uiStore';
import { cn } from '@/lib/cn';

export default function ImportPage() {
  const [file, setFile] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const toast = useUiStore((s) => s.toast);

  const batches = useLiveQuery(
    async () =>
      (await db.importBatches.toArray()).sort((a, b) => b.importedAt - a.importedAt).slice(0, 8),
    [],
    undefined,
  );

  const onDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const dropped = e.dataTransfer.files?.[0];
    if (dropped) setFile(dropped);
  }, []);

  return (
    <div className="flex flex-col gap-5">
      <header>
        <h1 className="text-xl font-semibold">Import from your bank</h1>
        <p className="mt-1 text-sm text-[var(--color-ink-2)]">
          Export a CSV or QFX file from online banking, then drop it here.
        </p>
      </header>

      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        className={cn(
          'rounded-2xl border-2 border-dashed p-8 text-center transition-colors',
          dragging
            ? 'border-[var(--color-brand)] bg-[var(--color-brand)]/5'
            : 'border-[var(--color-line)] bg-[var(--color-surface)]',
        )}
      >
        <FileUp size={32} className="mx-auto mb-3 text-[var(--color-ink-3)]" aria-hidden />
        <p className="mb-3 text-sm text-[var(--color-ink-2)]">Drop a file here, or choose one</p>
        <input
          ref={inputRef}
          type="file"
          accept={acceptedFileTypes().join(',')}
          className="sr-only"
          onChange={(e) => {
            const picked = e.target.files?.[0];
            if (picked) setFile(picked);
            e.target.value = '';
          }}
        />
        <Button onClick={() => inputRef.current?.click()}>Choose a file</Button>
        <p className="mt-3 text-xs text-[var(--color-ink-3)]">
          Accepts {acceptedFileTypes().join(', ')}
        </p>
      </div>

      <Card className="bg-[var(--color-surface-2)]">
        <div className="flex gap-3">
          <Info size={18} className="mt-0.5 shrink-0 text-[var(--color-ink-3)]" aria-hidden />
          <div className="text-sm text-[var(--color-ink-2)]">
            <p className="mb-2 font-medium text-[var(--color-ink)]">About Navy Federal</p>
            <p className="mb-2">
              Navy Federal has no public API, so no app can connect to your account directly without
              going through a bank aggregator. Exporting a file is the path that works today, and
              nothing you import here ever leaves this device.
            </p>
            <p>
              If NFCU offers <strong>QFX</strong> for your account, prefer it over CSV. QFX carries a
              stable id on every transaction, which makes duplicate detection exact rather than a
              best guess, and it fills in the account details for you.
            </p>
          </div>
        </div>
      </Card>

      {(batches?.length ?? 0) > 0 ? (
        <section>
          <SectionTitle>Recent imports</SectionTitle>
          <Card className="p-0">
            <ul className="divide-y divide-[var(--color-line)]">
              {(batches ?? []).map((b) => (
                <li key={b.id} className="flex items-center gap-3 px-4 py-3">
                  <div className="min-w-0 grow">
                    <p className="truncate text-sm font-medium">{b.fileName ?? 'Import'}</p>
                    <p className="text-xs text-[var(--color-ink-3)]">
                      {b.inserted} added · {b.skippedDuplicate} duplicates skipped
                      {b.errors.length > 0 && ` · ${b.errors.length} errors`}
                      {b.dateRange &&
                        ` · ${formatIsoDate(b.dateRange.from)} to ${formatIsoDate(b.dateRange.to)}`}
                      {b.revertedAt && ' · undone'}
                    </p>
                  </div>
                  {!b.revertedAt && b.inserted > 0 && (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={async () => {
                        const n = await revertBatch(b.id);
                        toast(`Removed ${n} imported transaction${n === 1 ? '' : 's'}`, 'info');
                      }}
                    >
                      <Undo2 size={14} aria-hidden /> Undo
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          </Card>
        </section>
      ) : (
        <EmptyState title="No imports yet" body="Your import history will appear here." />
      )}

      {file && <ImportWizard file={file} onClose={() => setFile(null)} />}
    </div>
  );
}
