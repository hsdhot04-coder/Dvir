import { useMemo, useState } from 'react';
import { Search, SlidersHorizontal, Trash2, X } from 'lucide-react';
import { useActiveAccounts, useCategories, useTransactions, useTrashCount } from '@/hooks/useAppData';
import { indexById } from '@/db/repositories/categories';
import { useUiStore } from '@/stores/uiStore';
import { TransactionRow } from './TransactionRow';
import { TrashSheet } from './TrashSheet';
import { EmptyState, SectionTitle } from '@/components/ui/misc';
import { Button } from '@/components/ui/Button';
import { formatRelativeDay } from '@/domain/dates';
import { formatMoney } from '@/domain/money';
import { cn } from '@/lib/cn';
import type { Transaction } from '@/domain/types';

const PAGE_SIZE = 200;

export default function TransactionsPage() {
  const search = useUiStore((s) => s.search);
  const setSearch = useUiStore((s) => s.setSearch);
  const filterCategoryIds = useUiStore((s) => s.filterCategoryIds);
  const setFilterCategoryIds = useUiStore((s) => s.setFilterCategoryIds);
  const filterAccountIds = useUiStore((s) => s.filterAccountIds);
  const setFilterAccountIds = useUiStore((s) => s.setFilterAccountIds);
  const clearFilters = useUiStore((s) => s.clearFilters);
  const setEditingTxnId = useUiStore((s) => s.setEditingTxnId);
  const setQuickAddOpen = useUiStore((s) => s.setQuickAddOpen);

  const [showFilters, setShowFilters] = useState(false);
  const [trashOpen, setTrashOpen] = useState(false);
  const [limit, setLimit] = useState(PAGE_SIZE);

  const categories = useCategories();
  const accounts = useActiveAccounts();
  const trashCount = useTrashCount();

  const txns = useTransactions({
    search: search || undefined,
    categoryIds: filterCategoryIds.length ? filterCategoryIds : undefined,
    accountIds: filterAccountIds.length ? filterAccountIds : undefined,
    includeExcluded: true,
  });

  const categoryIndex = useMemo(() => indexById(categories ?? []), [categories]);

  // Group by day, with a per-day net subtotal — the number people actually scan for.
  const days = useMemo(() => {
    const visible = (txns ?? []).slice(0, limit);
    const map = new Map<string, Transaction[]>();
    for (const t of visible) {
      const bucket = map.get(t.postedDate);
      if (bucket) bucket.push(t);
      else map.set(t.postedDate, [t]);
    }
    return [...map.entries()].map(([date, rows]) => ({
      date,
      rows,
      net: rows.reduce((sum, r) => sum + (r.excluded ? 0 : r.amountMinor), 0),
    }));
  }, [txns, limit]);

  const filtersActive = filterCategoryIds.length > 0 || filterAccountIds.length > 0 || search !== '';
  const total = txns?.length ?? 0;

  return (
    <div className="flex flex-col gap-3">
      <header className="flex items-center justify-between gap-2">
        <h1 className="text-xl font-semibold">Activity</h1>
        {(trashCount ?? 0) > 0 && (
          <Button variant="ghost" size="sm" onClick={() => setTrashOpen(true)}>
            <Trash2 size={16} aria-hidden /> {trashCount}
          </Button>
        )}
      </header>

      <div className="flex gap-2">
        <div className="relative grow">
          <Search
            size={16}
            aria-hidden
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--color-ink-3)]"
          />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search merchant, note…"
            aria-label="Search transactions"
            className="min-h-[44px] w-full rounded-xl border border-[var(--color-line)] bg-[var(--color-surface)] pl-9 pr-3 text-[16px]"
          />
        </div>
        <Button
          variant={showFilters || filtersActive ? 'primary' : 'secondary'}
          onClick={() => setShowFilters((v) => !v)}
          aria-expanded={showFilters}
          aria-label="Filters"
        >
          <SlidersHorizontal size={16} aria-hidden />
        </Button>
      </div>

      {showFilters && (
        <div className="flex flex-col gap-3 rounded-2xl border border-[var(--color-line)] bg-[var(--color-surface)] p-3">
          <FilterChips
            label="Category"
            options={(categories ?? [])
              .filter((c) => !c.archived)
              .map((c) => ({ id: c.id, label: c.name, color: c.color }))}
            selected={filterCategoryIds}
            onChange={setFilterCategoryIds}
          />
          {(accounts?.length ?? 0) > 1 && (
            <FilterChips
              label="Account"
              options={(accounts ?? []).map((a) => ({ id: a.id, label: a.name }))}
              selected={filterAccountIds}
              onChange={setFilterAccountIds}
            />
          )}
          {filtersActive && (
            <Button variant="ghost" size="sm" onClick={clearFilters} className="self-start">
              <X size={14} aria-hidden /> Clear all
            </Button>
          )}
        </div>
      )}

      {txns === undefined ? (
        <p className="py-10 text-center text-sm text-[var(--color-ink-3)]">Loading…</p>
      ) : total === 0 ? (
        <EmptyState
          title={filtersActive ? 'Nothing matches' : 'No transactions yet'}
          body={
            filtersActive
              ? 'Try clearing a filter or searching for something else.'
              : 'Add what you spent today, or import a statement from your bank.'
          }
          action={
            filtersActive ? (
              <Button variant="secondary" onClick={clearFilters}>
                Clear filters
              </Button>
            ) : (
              <Button onClick={() => setQuickAddOpen(true)}>Add an expense</Button>
            )
          }
        />
      ) : (
        <>
          <SectionTitle>
            {total} transaction{total === 1 ? '' : 's'}
          </SectionTitle>
          <div className="flex flex-col gap-4">
            {days.map((day) => (
              <section
                key={day.date}
                className="overflow-hidden rounded-2xl border border-[var(--color-line)] bg-[var(--color-surface)]"
              >
                <header className="flex items-baseline justify-between gap-3 border-b border-[var(--color-line)] px-3 py-2">
                  <h3 className="text-sm font-semibold">{formatRelativeDay(day.date)}</h3>
                  <span className="tnum text-xs text-[var(--color-ink-3)]">
                    {formatMoney(day.net)}
                  </span>
                </header>
                <ul className="divide-y divide-[var(--color-line)]">
                  {day.rows.map((t) => (
                    <TransactionRow
                      key={t.id}
                      txn={t}
                      category={categoryIndex.get(t.categoryId)}
                      onOpen={setEditingTxnId}
                    />
                  ))}
                </ul>
              </section>
            ))}
          </div>

          {total > limit && (
            <Button variant="secondary" onClick={() => setLimit((l) => l + PAGE_SIZE)}>
              Show more ({total - limit} left)
            </Button>
          )}
        </>
      )}

      <TrashSheet open={trashOpen} onClose={() => setTrashOpen(false)} />
    </div>
  );
}

function FilterChips({
  label,
  options,
  selected,
  onChange,
}: {
  label: string;
  options: Array<{ id: string; label: string; color?: string }>;
  selected: string[];
  onChange: (ids: string[]) => void;
}) {
  return (
    <fieldset>
      <legend className="pb-1.5 text-xs font-semibold uppercase tracking-wide text-[var(--color-ink-3)]">
        {label}
      </legend>
      <div className="flex flex-wrap gap-1.5">
        {options.map((o) => {
          const on = selected.includes(o.id);
          return (
            <button
              key={o.id}
              type="button"
              aria-pressed={on}
              onClick={() => onChange(on ? selected.filter((id) => id !== o.id) : [...selected, o.id])}
              className={cn(
                'rounded-full border px-3 py-1 text-xs font-medium transition-colors',
                on
                  ? 'border-transparent text-white'
                  : 'border-[var(--color-line)] text-[var(--color-ink-2)]',
              )}
              style={on ? { backgroundColor: o.color ?? 'var(--color-brand)' } : undefined}
            >
              {o.label}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}
