import { useState } from 'react';
import { formatMoney } from '@/domain/money';
import type { Minor } from '@/domain/types';
import { cn } from '@/lib/cn';

export interface RankedBarDatum {
  id: string;
  label: string;
  valueMinor: Minor;
  share: number;
  deltaMinor?: Minor;
  count?: number;
  /** Identity dot beside the label. Decorative — never the sole encoding. */
  dotColor?: string;
}

interface Props {
  data: RankedBarDatum[];
  onSelect?: (id: string) => void;
  currency?: string;
  emptyLabel?: string;
  maxRows?: number;
}

/**
 * Ranked horizontal bars.
 *
 * Chosen over a donut deliberately. There are far more categories than any
 * palette can keep distinguishable — a donut would need a cycled hue per slice,
 * which is exactly the failure mode where two slices become indistinguishable
 * to a colourblind reader. Here every row carries its own name and amount, so
 * identity never rests on colour at all, and magnitudes are directly comparable
 * along a shared baseline instead of by arc angle.
 *
 * The category's own colour survives only as a small identity dot.
 */
export function RankedBars({ data, onSelect, currency = 'USD', emptyLabel, maxRows }: Props) {
  const [showAll, setShowAll] = useState(false);
  const rows = data.filter((d) => d.valueMinor > 0);

  if (rows.length === 0) {
    return (
      <p className="py-6 text-center text-sm text-[var(--color-ink-3)]">
        {emptyLabel ?? 'Nothing to show yet.'}
      </p>
    );
  }

  const max = Math.max(...rows.map((r) => r.valueMinor));
  const limit = maxRows ?? 8;
  const visible = showAll ? rows : rows.slice(0, limit);

  return (
    <div>
      <ul className="flex flex-col gap-2.5">
        {visible.map((row) => {
          const pct = max === 0 ? 0 : (row.valueMinor / max) * 100;
          const content = (
            <>
              <div className="mb-1 flex items-baseline justify-between gap-2">
                <span className="flex min-w-0 items-center gap-1.5">
                  {row.dotColor && (
                    <span
                      aria-hidden
                      className="h-2 w-2 shrink-0 rounded-full"
                      style={{ backgroundColor: row.dotColor }}
                    />
                  )}
                  <span className="truncate text-sm">{row.label}</span>
                </span>
                <span className="shrink-0 text-sm font-medium tnum">
                  {formatMoney(row.valueMinor, { currency, signDisplay: 'never' })}
                </span>
              </div>
              {/* 6px track, 4px rounded data-end anchored to a shared baseline. */}
              <div className="flex items-center gap-2">
                <div className="h-1.5 grow overflow-hidden rounded-full bg-[var(--color-surface-3)]">
                  <div
                    className="h-full rounded-full"
                    style={{ width: `${pct}%`, backgroundColor: 'var(--chart-series-1)' }}
                  />
                </div>
                <span className="w-16 shrink-0 text-right text-xs tnum text-[var(--chart-muted)]">
                  {Math.round(row.share * 100)}%
                  {row.deltaMinor !== undefined && row.deltaMinor !== 0 && (
                    <span
                      className={cn(
                        'ml-1',
                        row.deltaMinor > 0 ? 'text-[var(--color-spend)]' : 'text-[var(--color-income)]',
                      )}
                    >
                      {row.deltaMinor > 0 ? '▲' : '▼'}
                    </span>
                  )}
                </span>
              </div>
            </>
          );

          return (
            <li key={row.id}>
              {onSelect ? (
                <button
                  type="button"
                  onClick={() => onSelect(row.id)}
                  className="w-full rounded-lg px-1 py-1 text-left transition-colors hover:bg-[var(--color-surface-2)]"
                  title={
                    row.deltaMinor !== undefined
                      ? `${row.label}: ${formatMoney(row.valueMinor, { currency, signDisplay: 'never' })}, ${
                          row.deltaMinor >= 0 ? 'up' : 'down'
                        } ${formatMoney(Math.abs(row.deltaMinor), { currency, signDisplay: 'never' })} vs last month`
                      : undefined
                  }
                >
                  {content}
                </button>
              ) : (
                <div className="px-1 py-1">{content}</div>
              )}
            </li>
          );
        })}
      </ul>

      {rows.length > limit && (
        <button
          type="button"
          onClick={() => setShowAll((v) => !v)}
          className="mt-3 text-sm font-medium text-[var(--color-brand-ink)]"
        >
          {showAll ? 'Show less' : `Show all ${rows.length}`}
        </button>
      )}
    </div>
  );
}
