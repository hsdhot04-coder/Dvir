import { useId, useMemo, useState } from 'react';
import type { NetWorthPoint } from '@/domain/accounts';
import { formatMoney } from '@/domain/money';
import { formatIsoDate, formatMonthKey, monthKeyOf } from '@/domain/dates';

interface Props {
  points: readonly NetWorthPoint[];
  currency?: string;
  /** Points at or after this date are drawn dashed — see the comment below. */
  staleFrom?: string | null;
  height?: number;
}

const W = 640;
const PAD = { top: 14, right: 12, bottom: 26, left: 12 };

/**
 * Net worth over time.
 *
 * A separate component from TrendChart on purpose. TrendChart is anchored at
 * zero and assumes positive bars; net worth is **signed** — a household with
 * more debt than assets is a real state this has to draw honestly, with the zero
 * line visible in the plot rather than at its floor.
 *
 * Two other things it does that a spending chart does not need:
 *
 *   1. **Gaps are gaps.** A month before any account reported is `null` and the
 *      line simply does not start there. Substituting 0 would draw a plunge to
 *      the origin and read as "you were broke", which is a claim the app cannot
 *      make.
 *   2. **Stale segments are dashed.** Every balance here was typed by hand, and
 *      carried-forward values look exactly as confident as fresh ones. The dash
 *      is the only visual difference between "this is what you had" and "this is
 *      the last thing you told me".
 */
export function NetWorthChart({ points, currency = 'USD', staleFrom, height = 200 }: Props) {
  const titleId = useId();
  const [activeIndex, setActiveIndex] = useState<number | null>(null);

  const known = useMemo(() => points.filter((p) => p.netMinor !== null), [points]);

  const geom = useMemo(() => {
    if (known.length === 0) return null;

    const values = known.map((p) => p.netMinor!);
    let min = Math.min(...values, 0);
    let max = Math.max(...values, 0);
    if (min === max) {
      // A flat line still needs a band to sit in, or it lands on the axis.
      min -= 1000;
      max += 1000;
    }
    const plotW = W - PAD.left - PAD.right;
    const plotH = height - PAD.top - PAD.bottom;
    const step = points.length > 1 ? plotW / (points.length - 1) : 0;

    const x = (i: number) => PAD.left + i * step;
    const y = (v: number) => PAD.top + ((max - v) / (max - min)) * plotH;

    return { x, y, min, max, plotH, zeroY: y(0) };
  }, [known, points.length, height]);

  /*
   * One reading is a number, not a trend.
   *
   * Drawing a single dot in a full-height plot implies a line that does not
   * exist yet, and the axis labels underneath would both show the same date.
   * The headline figure above already says what one reading says.
   */
  if (!geom || known.length < 2) {
    return (
      <p className="py-6 text-center text-sm text-[var(--color-ink-3)]">
        {known.length === 0
          ? 'Record a balance on an account and your net worth will chart itself here.'
          : 'Record another balance next month and the trend appears here.'}
      </p>
    );
  }

  const money = (v: number) => formatMoney(v, { currency });

  /*
   * Segments, not one path.
   *
   * Each run of consecutive known points is its own polyline, so a gap in the
   * middle leaves a gap on screen instead of a straight line implying data that
   * was never entered. Runs are then split again at `staleFrom` so the tail can
   * be dashed.
   */
  const segments: Array<{ d: string; stale: boolean }> = [];
  let run: Array<{ i: number; v: number }> = [];

  const flush = () => {
    if (run.length === 0) return;
    let current: Array<{ i: number; v: number }> = [];
    let currentStale: boolean | null = null;

    for (const pt of run) {
      const stale = staleFrom !== null && staleFrom !== undefined && points[pt.i]!.asOf >= staleFrom;
      if (currentStale === null) currentStale = stale;
      if (stale !== currentStale) {
        // Repeat the boundary point so the two segments meet rather than break.
        current.push(pt);
        segments.push({ d: toPath(current, geom), stale: currentStale });
        current = [pt];
        currentStale = stale;
      } else {
        current.push(pt);
      }
    }
    if (current.length > 1) segments.push({ d: toPath(current, geom), stale: currentStale ?? false });
    else if (current.length === 1 && segments.length === 0) {
      // A lone point still deserves a mark.
      segments.push({ d: toPath([...current, ...current], geom), stale: currentStale ?? false });
    }
    run = [];
  };

  points.forEach((p, i) => {
    if (p.netMinor === null) flush();
    else run.push({ i, v: p.netMinor });
  });
  flush();

  const first = known[0]!;
  const last = known[known.length - 1]!;
  const changeMinor = last.netMinor! - first.netMinor!;
  const active = activeIndex === null ? null : points[activeIndex];

  return (
    <figure className="m-0">
      <svg
        viewBox={`0 0 ${W} ${height}`}
        role="img"
        aria-labelledby={titleId}
        preserveAspectRatio="none"
        className="w-full"
        style={{ height }}
      >
        <title id={titleId}>
          {`Net worth from ${formatIsoDate(first.asOf)} to ${formatIsoDate(last.asOf)}: ` +
            `${money(first.netMinor!)} to ${money(last.netMinor!)}, ` +
            `${changeMinor >= 0 ? 'up' : 'down'} ${money(Math.abs(changeMinor))}.`}
        </title>

        {/* Zero line, drawn only when the range actually crosses it. */}
        {geom.min < 0 && (
          <line
            x1={PAD.left}
            x2={W - PAD.right}
            y1={geom.zeroY}
            y2={geom.zeroY}
            stroke="var(--color-line)"
            strokeWidth={1}
            strokeDasharray="2 3"
          />
        )}

        {segments.map((seg, i) => (
          <path
            key={i}
            d={seg.d}
            fill="none"
            stroke="var(--chart-series-1)"
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeDasharray={seg.stale ? '5 4' : undefined}
          />
        ))}

        {points.map((p, i) =>
          p.netMinor === null ? null : (
            <circle
              key={p.asOf}
              cx={geom.x(i)}
              cy={geom.y(p.netMinor)}
              r={activeIndex === i ? 4 : 2.5}
              fill="var(--chart-series-1)"
            />
          ),
        )}

        {/* Oversized transparent hit targets, matching TrendChart's pattern. */}
        {points.map((p, i) => (
          <rect
            key={`hit-${p.asOf}`}
            x={geom.x(i) - (W - PAD.left - PAD.right) / Math.max(1, points.length * 2)}
            y={0}
            width={(W - PAD.left - PAD.right) / Math.max(1, points.length)}
            height={height}
            fill="transparent"
            tabIndex={0}
            role="img"
            aria-label={`${formatIsoDate(p.asOf)}: ${p.netMinor === null ? 'not recorded yet' : money(p.netMinor)}`}
            onMouseEnter={() => setActiveIndex(i)}
            onMouseLeave={() => setActiveIndex((v) => (v === i ? null : v))}
            onFocus={() => setActiveIndex(i)}
            onBlur={() => setActiveIndex(null)}
          />
        ))}
      </svg>

      <div className="flex items-baseline justify-between px-1 pt-1 text-xs text-[var(--color-ink-3)]">
        {/*
          * Month and year, not a short date. This range is normally 13 months,
          * and "08/31 … 08/31" at the two ends says nothing at all.
          */}
        <span>{formatMonthKey(monthKeyOf(first.asOf), 'short')}</span>
        <span role="status" className="tnum text-[var(--color-ink-2)]">
          {active
            ? `${formatIsoDate(active.asOf, 'short')} · ${
                active.netMinor === null ? 'not recorded' : money(active.netMinor)
              }`
            : `${changeMinor >= 0 ? '▲' : '▼'} ${money(Math.abs(changeMinor))} over this range`}
        </span>
        <span>{formatMonthKey(monthKeyOf(last.asOf), 'short')}</span>
      </div>
    </figure>
  );
}

function toPath(
  pts: Array<{ i: number; v: number }>,
  geom: { x: (i: number) => number; y: (v: number) => number },
): string {
  return pts.map((p, n) => `${n === 0 ? 'M' : 'L'}${geom.x(p.i)},${geom.y(p.v)}`).join(' ');
}
