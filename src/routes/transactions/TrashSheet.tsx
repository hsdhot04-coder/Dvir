import { useLiveQuery } from 'dexie-react-hooks';
import { Sheet } from '@/components/ui/Sheet';
import { Button } from '@/components/ui/Button';
import { Amount, EmptyState } from '@/components/ui/misc';
import * as txnRepo from '@/db/repositories/transactions';
import { formatIsoDate } from '@/domain/dates';
import { useUiStore } from '@/stores/uiStore';

export function TrashSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const rows = useLiveQuery(() => txnRepo.listDeleted(), [], undefined);
  const toast = useUiStore((s) => s.toast);

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Trash"
      footer={
        (rows?.length ?? 0) > 0 ? (
          <Button
            variant="danger"
            className="w-full"
            onClick={async () => {
              const n = await txnRepo.emptyTrash();
              toast(`Permanently deleted ${n} transaction${n === 1 ? '' : 's'}`, 'info');
            }}
          >
            Empty trash permanently
          </Button>
        ) : undefined
      }
    >
      {(rows?.length ?? 0) === 0 ? (
        <EmptyState title="Trash is empty" body="Deleted transactions land here so you can undo." />
      ) : (
        <ul className="divide-y divide-[var(--color-line)]">
          {(rows ?? []).map((t) => (
            <li key={t.id} className="flex items-center gap-3 py-2.5">
              <div className="min-w-0 grow">
                <p className="truncate text-sm font-medium">{t.merchantName || t.descriptionRaw}</p>
                <p className="text-xs text-[var(--color-ink-3)]">{formatIsoDate(t.postedDate)}</p>
              </div>
              <Amount minor={t.amountMinor} currency={t.currency} className="shrink-0 text-sm" />
              <Button size="sm" variant="secondary" onClick={() => void txnRepo.restore(t.id)}>
                Restore
              </Button>
            </li>
          ))}
        </ul>
      )}
    </Sheet>
  );
}
