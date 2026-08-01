import { useId, useState } from 'react';
import { formatMoney, formatMoneyCompact } from '@/domain/money';
import { formatMonthKey } from '@/domain/dates';
import type { MonthKey } from '@/domain/types';
import type { TrendPoint } from '@/domain/analytics/summary';

interface Props {
  points: TrendPoint[];
  currency?: string;
  showIncome?: boolean;
  onSelectMonth?: (m: MonthKey) => void;
  selectedMonth?: MonthKey;
}

/**
 * Monthly spend (and optionally income) as grouped bars.
 *
 * Hand-rolled SVG rather than a charting library: this is two series of a dozen
 * points, and rolling it gives exact control over the mark spec — 2px gaps
 * between adjacent fills, rounded data-ends anchored to the baseline, recessive
 * grid — for none of the bundle cost.
 *
 * A single y-scale, always. Spend and income are the same unit, so they share
 * one axis; a second scale would let the two series be silently incomparable.
 */
export function TrendChart({
  points,
  currency = 'USD',
  showIncome = false,
  onSelectMonth,
  selectedMonth,
}: Props) {
  const titleId = useId();
  const [hover, setHover] = useState<number | null>(null);

  if (points.length === 0) {
    return <p className="py-6 text-center text-sm text-[var(--color-ink-3)]">No history yet.</p>;
  }

  const W = 640;
  const H = 200;
  const PAD_L = 48;
  const PAD_R = 8;
  const PAD_T = 12;
  const PAD_B = 28;
  const plotW = W - PAD_L - PAD_R;
  const plotH = H - PAD_T - PAD_B;

  const maxValue = Math.max(
    1,
    ...points.map((p) => (showIncome ? Math.max(p.spentMinor, p.incomeMinor) : p.spentMinor)),
  );
  // Round the axis top up to a clean number so the ticks read sensibly.
  const magnitude = 10 ** Math.max(0, String(Math.round(maxValue / 100)).length - 1) * 100;
  const axisMax = Math.ceil(maxValue / magnitude) * magnitude || maxValue;

  const slot = plotW / points.length;
  const seriesCount = showIncome ? 2 : 1;
  const GAP = 2; // surface gap between adjacent fills
  const groupW = Math.min(slot - 8, 44);
  const barW = Math.max(4, (groupW - GAP * (seriesCount - 1)) / seriesCount);

  const y = (v: number) => PAD_T + plotH - (v / axisMax) * plotH;
  const ticks = [0, 0.5, 1].map((f) => f * axisMax);

  const active = hover !== null ? points[hover] : null;

  return (
    <figure className="m-0">
      <div className="relative">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          className="w-full"
          role="img"
          aria-labelledby={titleId}
          preserveAspectRatio="xMidYMid meet"
        >
          <title id={titleId}>
            Monthly spending{showIncome ? ' and income' : ''} for the last {points.length} months
          </title>

          {/* Recessive gridlines and axis labels. */}
          {ticks.map((t) => (
            <g key={t}>
              <line
                x1={PAD_L}
                x2={W - PAD_R}
                y1={y(t)}
                y2={y(t)}
                stroke="var(--chart-grid)"
                strokeWidth={1}
              />
              <text
                x={PAD_L - 6}
                y={y(t) + 4}
                textAnchor="end"
                fontSize={10}
                fill="var(--chart-muted)"
                className="tnum"
              >
                {formatMoneyCompact(t, { currency })}
              </text>
            </g>
          ))}

          {points.map((p, i) => {
            const groupX = PAD_L + i * slot + (slot - groupW) / 2;
            const isSelected = selectedMonth === p.month;
            const spendH = Math.max(0, plotH - (y(p.spentMinor) - PAD_T));
            const incomeH = Math.max(0, plotH - (y(p.incomeMinor) - PAD_T));

            return (
              <g
                key={p.month}
                onMouseEnter={() => setHover(i)}
                onMouseLeave={() => setHover((h) => (h === i ? null : h))}
                onFocus={() => setHover(i)}
                onBlur={() => setHover(null)}
              >
                {/* Hit target spans the whole slot — bigger than the mark. */}
                <rect
                  x={PAD_L + i * slot}
                  y={PAD_T}
                  width={slot}
                  height={plotH}
                  fill="transparent"
                  tabIndex={onSelectMonth ? 0 : -1}
                  role={onSelectMonth ? 'button' : undefined}
                  aria-label={`${formatMonthKey(p.month)}: ${formatMoney(p.spentMinor, {
                    currency,
                    signDisplay: 'never',
                  })} spent`}
                  onClick={() => onSelectMonth?.(p.month)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onSelectMonth?.(p.month);
                    }
                  }}
                  style={{ cursor: onSelectMonth ? 'pointer' : 'default' }}
                />
                <rect
                  x={groupX}
                  y={y(p.spentMinor)}
                  width={barW}
                  height={spendH}
                  rx={Math.min(4, barW / 2)}
                  fill="var(--chart-series-1)"
                  opacity={hover === null || hover === i ? 1 : 0.45}
                />
                {showIncome && (
                  <rect
                    x={groupX + barW + GAP}
                    y={y(p.incomeMinor)}
                    width={barW}
                    height={incomeH}
                    rx={Math.min(4, barW / 2)}
                    fill="var(--chart-series-2)"
                    opacity={hover === null || hover === i ? 1 : 0.45}
                  />
                )}
                {isSelected && (
                  <rect
                    x={PAD_L + i * slot + 1}
                    y={PAD_T}
                    width={slot - 2}
                    height={plotH}
                    fill="none"
                    stroke="var(--color-brand)"
                    strokeWidth={1.5}
                    rx={6}
                  />
                )}
                <text
                  x={PAD_L + i * slot + slot / 2}
                  y={H - 10}
                  textAnchor="middle"
                  fontSize={10}
                  fill="var(--chart-muted)"
                >
                  {formatMonthKey(p.month, 'short').split(' ')[0]}
                </text>
              </g>
            );
          })}

          {/* Baseline sits above the marks so bars read as anchored to it. */}
          <line
            x1={PAD_L}
            x2={W - PAD_R}
            y1={y(0)}
            y2={y(0)}
            stroke="var(--chart-axis)"
            strokeWidth={1}
          />
        </svg>

        {active && (
          <div
            className="pointer-events-none absolute left-1/2 top-0 -translate-x-1/2 rounded-lg border border-[var(--color-line)] bg-[var(--color-surface)] px-2.5 py-1.5 text-xs shadow-lg"
            role="status"
          >
            <p className="font-semibold">{formatMonthKey(active.month)}</p>
            <p className="tnum">
              Spent {formatMoney(active.spentMinor, { currency, signDisplay: 'never' })}
            </p>
            {showIncome && (
              <p className="tnum">
                Income {formatMoney(active.incomeMinor, { currency, signDisplay: 'never' })}
              </p>
            )}
          </div>
        )}
      </div>

      {/* Two series always get a legend; one series is named by the title. */}
      {showIncome && (
        <figcaption className="mt-2 flex justify-center gap-4 text-xs text-[var(--color-ink-2)]">
          <span className="flex items-center gap-1.5">
            <span
              aria-hidden
              className="h-2.5 w-2.5 rounded-sm"
              style={{ backgroundColor: 'var(--chart-series-1)' }}
            />
            Spent
          </span>
          <span className="flex items-center gap-1.5">
            <span
              aria-hidden
              className="h-2.5 w-2.5 rounded-sm"
              style={{ backgroundColor: 'var(--chart-series-2)' }}
            />
            Income
          </span>
        </figcaption>
      )}
    </figure>
  );
}
