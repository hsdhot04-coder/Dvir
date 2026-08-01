import { useMemo } from 'react';
import type { Category, Uuid } from '@/domain/types';
import { iconFor } from './icons';
import { cn } from '@/lib/cn';

interface Props {
  categories: Category[];
  value: Uuid | null;
  onChange: (id: Uuid) => void;
  /** Merchant keys the user picks often, surfaced first. */
  recentIds?: Uuid[];
  kinds?: Category['kind'][];
}

function Glyph({ name, size = 18 }: { name?: string; size?: number }) {
  const C = iconFor(name);
  return <C size={size} aria-hidden />;
}

/**
 * Category grid, recents first.
 *
 * A dropdown would cost a tap to open plus a scroll to find; a flat grid with
 * the categories you actually use at the top keeps entry inside the ten-second
 * budget the quick-add form is designed around.
 */
export function CategoryPicker({ categories, value, onChange, recentIds = [], kinds }: Props) {
  const ordered = useMemo(() => {
    const eligible = categories.filter(
      (c) => !c.archived && (!kinds || kinds.includes(c.kind)),
    );
    const rank = new Map(recentIds.map((id, i) => [id, i]));
    return [...eligible].sort((a, b) => {
      const ra = rank.get(a.id) ?? Number.MAX_SAFE_INTEGER;
      const rb = rank.get(b.id) ?? Number.MAX_SAFE_INTEGER;
      return ra === rb ? a.sortOrder - b.sortOrder : ra - rb;
    });
  }, [categories, recentIds, kinds]);

  return (
    <div
      role="radiogroup"
      aria-label="Category"
      className="grid grid-cols-3 gap-2 sm:grid-cols-4"
    >
      {ordered.map((c) => {
        const selected = c.id === value;
        return (
          <button
            key={c.id}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => onChange(c.id)}
            className={cn(
              'flex min-h-[68px] flex-col items-center justify-center gap-1 rounded-xl border p-2 text-center transition-colors',
              selected
                ? 'border-transparent text-white'
                : 'border-[var(--color-line)] bg-[var(--color-surface)] text-[var(--color-ink-2)] hover:bg-[var(--color-surface-2)]',
            )}
            style={selected ? { backgroundColor: c.color } : undefined}
          >
            <Glyph name={c.icon} />
            <span className="line-clamp-2 text-[11px] font-medium leading-tight">{c.name}</span>
          </button>
        );
      })}
    </div>
  );
}

export { Glyph as CategoryGlyph };
