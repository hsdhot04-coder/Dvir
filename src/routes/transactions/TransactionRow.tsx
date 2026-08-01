import { memo } from 'react';
import type { Category, Transaction } from '@/domain/types';
import { CategoryGlyph } from '@/components/CategoryPicker';
import { Amount } from '@/components/ui/misc';
import { cn } from '@/lib/cn';

interface Props {
  txn: Transaction;
  category?: Category;
  onOpen: (id: string) => void;
}

export const TransactionRow = memo(function TransactionRow({ txn, category, onOpen }: Props) {
  return (
    <li>
      <button
        type="button"
        onClick={() => onOpen(txn.id)}
        className={cn(
          'flex w-full items-center gap-3 px-3 py-2.5 text-left transition-colors',
          'hover:bg-[var(--color-surface-2)]',
          txn.excluded && 'opacity-50',
        )}
      >
        <span
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white"
          style={{ backgroundColor: category?.color ?? '#94a3b8' }}
          aria-hidden
        >
          <CategoryGlyph name={category?.icon} size={16} />
        </span>

        <span className="min-w-0 grow">
          <span className="block truncate text-sm font-medium">
            {txn.merchantName || txn.descriptionRaw}
          </span>
          <span className="block truncate text-xs text-[var(--color-ink-3)]">
            {category?.name ?? 'Uncategorized'}
            {txn.notes ? ` · ${txn.notes}` : ''}
            {txn.pending ? ' · Pending' : ''}
            {txn.excluded ? ' · Excluded' : ''}
          </span>
        </span>

        <Amount minor={txn.amountMinor} currency={txn.currency} className="shrink-0 text-sm" />
      </button>
    </li>
  );
});
