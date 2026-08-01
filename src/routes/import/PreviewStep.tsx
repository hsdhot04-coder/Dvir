import { useMemo, useState } from 'react';
import type { Category } from '@/domain/types';
import type { ImportPreview } from '@/import/pipeline';
import { indexById } from '@/db/repositories/categories';
import { formatMoney } from '@/domain/money';
import { formatIsoDate } from '@/domain/dates';
import { Badge } from '@/components/ui/misc';
import { cn } from '@/lib/cn';

interface Props {
  preview: ImportPreview;
  categories: Category[];
}

type Filter = 'new' | 'duplicates' | 'flagged' | 'errors';

export function PreviewStep({ preview, categories }: Props) {
  const [filter, setFilter] = useState<Filter>('new');
  const categoryIndex = useMemo(() => indexById(categories), [categories]);

  const rows = useMemo(() => {
    switch (filter) {
      case 'new':
        return preview.rows.filter((r) => r.action === 'insert' && !r.duplicateOfId);
      case 'duplicates':
        return preview.rows.filter((r) => r.action === 'skip');
      case 'flagged':
        return preview.rows.filter((r) => r.duplicateOfId);
      default:
        return [];
    }
  }, [preview.rows, filter]);

  const tabs: Array<{ id: Filter; label: string; count: number }> = [
    { id: 'new', label: 'New', count: preview.counts.toInsert - preview.counts.flagged },
    { id: 'duplicates', label: 'Duplicates', count: preview.counts.duplicates },
    { id: 'flagged', label: 'Possible dupes', count: preview.counts.flagged },
    { id: 'errors', label: 'Errors', count: preview.counts.errors },
  ];

  return (
    <div className="flex flex-col gap-3">
      {/* Counts are always visible. A row that failed to parse is not in any
          total, and nothing in the app can detect that later — so it is stated
          here rather than tucked away. */}
      <dl className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
        <Stat label="Read" value={preview.counts.parsed} />
        <Stat label="To add" value={preview.counts.toInsert} tone="good" />
        <Stat label="Duplicates" value={preview.counts.duplicates} />
        <Stat
          label="Unreadable"
          value={preview.counts.errors}
          tone={preview.counts.errors > 0 ? 'bad' : undefined}
        />
      </dl>

      {preview.dateRange && (
        <p className="text-xs text-[var(--color-ink-3)]">
          {formatIsoDate(preview.dateRange.from)} – {formatIsoDate(preview.dateRange.to)}
        </p>
      )}

      <div className="flex gap-1 overflow-x-auto rounded-xl bg-[var(--color-surface-3)] p-1 no-scrollbar">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setFilter(t.id)}
            aria-pressed={filter === t.id}
            className={cn(
              'shrink-0 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors',
              filter === t.id
                ? 'bg-[var(--color-surface)] text-[var(--color-ink)] shadow-sm'
                : 'text-[var(--color-ink-2)]',
            )}
          >
            {t.label} ({t.count})
          </button>
        ))}
      </div>

      {filter === 'errors' ? (
        preview.errors.length === 0 ? (
          <p className="py-6 text-center text-sm text-[var(--color-ink-3)]">
            Every row was read successfully.
          </p>
        ) : (
          <ul className="max-h-72 overflow-y-auto rounded-xl border border-[var(--color-line)] divide-y divide-[var(--color-line)] text-sm">
            {preview.errors.map((e, i) => (
              <li key={i} className="px-3 py-2">
                <span className="font-medium">Row {e.row}</span>
                <span className="block text-xs text-[var(--color-ink-2)]">{e.message}</span>
              </li>
            ))}
          </ul>
        )
      ) : rows.length === 0 ? (
        <p className="py-6 text-center text-sm text-[var(--color-ink-3)]">Nothing here.</p>
      ) : (
        <ul className="max-h-72 overflow-y-auto rounded-xl border border-[var(--color-line)] divide-y divide-[var(--color-line)]">
          {rows.slice(0, 300).map((r, i) => (
            <li key={i} className="flex items-center gap-2 px-3 py-2">
              <div className="min-w-0 grow">
                <p className="truncate text-sm font-medium">{r.merchantName}</p>
                <p className="truncate text-xs text-[var(--color-ink-3)]">
                  {formatIsoDate(r.draft.postedDate)} ·{' '}
                  {categoryIndex.get(r.categoryId)?.name ?? 'Uncategorized'}
                  {r.categorySource === 'merchant-history' && ' (from your history)'}
                </p>
              </div>
              {r.duplicateOfId && <Badge tone="warn">dupe?</Badge>}
              <span
                className={cn(
                  'shrink-0 text-sm tnum',
                  r.draft.amountMinor > 0 && 'text-[var(--color-income)]',
                  r.action === 'skip' && 'opacity-50',
                )}
              >
                {formatMoney(r.draft.amountMinor)}
              </span>
            </li>
          ))}
        </ul>
      )}

      {filter === 'flagged' && preview.counts.flagged > 0 && (
        <p className="text-xs text-[var(--color-ink-2)]">
          These look like something already recorded, a day or two apart. They will be imported and
          marked rather than dropped — silently discarding them could lose a real transaction.
        </p>
      )}
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: number; tone?: 'good' | 'bad' }) {
  return (
    <div className="rounded-xl bg-[var(--color-surface-2)] px-3 py-2">
      <dt className="text-[11px] uppercase tracking-wide text-[var(--color-ink-3)]">{label}</dt>
      <dd
        className={cn(
          'text-lg font-semibold tnum',
          tone === 'good' && 'text-[var(--color-income)]',
          tone === 'bad' && 'text-[var(--color-spend)]',
        )}
      >
        {value}
      </dd>
    </div>
  );
}
