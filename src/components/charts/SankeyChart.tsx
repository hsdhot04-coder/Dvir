import { useId, useMemo, useState } from 'react';
import { layoutSankey, DEFAULT_GEOMETRY, type LaidOutNode, type SankeyGeometry } from '@/domain/analytics/sankey';
import type { CashFlow } from '@/domain/analytics/cashflow';
import { formatMoney } from '@/domain/money';
import { iconFor } from '@/components/icons';
import { cn } from '@/lib/cn';

interface Props {
  flow: CashFlow;
  currency?: string;
  geometry?: SankeyGeometry;
  onSelectNode?: (node: LaidOutNode) => void;
  selectedNodeId?: string;
}

/** Matches TrendChart's dim level, so hover feels the same across the app. */
const DIM_OPACITY = 0.45;

/** Below this band height there is no room for the amount line. */
const MIN_HEIGHT_FOR_DETAIL = 26;
/**
 * Below this a band is under half a percent of the total, which buildCashFlow
 * has already folded into "Other" — so nothing this thin should reach here.
 */
const MIN_HEIGHT_FOR_LABEL = 5;
/** Height of a two-line label block, and of a one-line one. */
const LABEL_H_DETAIL = 28;
const LABEL_H_PLAIN = 15;
/** Past this much drift from its band, a leader line stops being followable. */
const MAX_LABEL_DRIFT = 90;

function fillFor(colorSlot: number | null): string {
  // Colour is never computed here — the CSS cascade swaps light/dark.
  return colorSlot === null ? 'var(--chart-cat-other)' : `var(--chart-cat-${colorSlot})`;
}

interface PlacedLabel {
  node: LaidOutNode;
  showDetail: boolean;
  /** Top of the label block. Equals the band's centre unless it was pushed. */
  top: number;
  /** True when the label no longer sits on its band and needs a leader line. */
  drifted: boolean;
}

/**
 * Place one label per band, pushing rather than dropping.
 *
 * Band heights are exactly proportional, so a run of small categories produces a
 * run of bands far thinner than a line of text. Centring each label on its own
 * band would pile them on top of each other; skipping the losers would leave
 * anonymous stripes with no way to tell what they are.
 *
 * So this walks each column top to bottom keeping a cursor: a label sits at its
 * band's centre when it fits, and slides down to just below its predecessor when
 * it doesn't. Anything that slid gets a leader line back to its band. A label
 * that would have to travel further than MAX_LABEL_DRIFT is dropped — past that
 * distance the line is harder to follow than the table, which is the fallback
 * that view exists for.
 */
function placeLabels(nodes: readonly LaidOutNode[], layerCount: number): PlacedLabel[] {
  const out: PlacedLabel[] = [];

  for (let layer = 0; layer < layerCount; layer++) {
    const inLayer = nodes.filter((n) => n.layer === layer).sort((a, b) => a.y - b.y);
    let cursor = -Infinity;

    for (const node of inLayer) {
      if (node.h < MIN_HEIGHT_FOR_LABEL) continue;
      const showDetail = node.h >= MIN_HEIGHT_FOR_DETAIL;
      const labelH = showDetail ? LABEL_H_DETAIL : LABEL_H_PLAIN;
      const ideal = node.y + node.h / 2 - labelH / 2;
      const top = Math.max(ideal, cursor);
      if (top - ideal > MAX_LABEL_DRIFT) continue;
      cursor = top + labelH + 3;
      out.push({ node, showDetail, top, drifted: top - ideal > 2 });
    }
  }
  return out;
}

/**
 * Cash-flow Sankey.
 *
 * Ribbons are drawn at FULL opacity on purpose. The flow graph is a tree, so no
 * two ribbons ever overlap and transparency buys nothing — but it would
 * composite the validated hues against the surface into colours that were never
 * checked for colour-vision separation.
 */
export function SankeyChart({
  flow,
  currency = 'USD',
  geometry = DEFAULT_GEOMETRY,
  onSelectNode,
  selectedNodeId,
}: Props) {
  const titleId = useId();
  const [hoverId, setHoverId] = useState<string | null>(null);

  const layout = useMemo(() => layoutSankey(flow, geometry), [flow, geometry]);

  const related = useMemo(() => {
    if (!hoverId) return null;
    const ids = new Set<string>([hoverId]);
    for (const link of layout.links) {
      if (link.sourceId === hoverId) ids.add(link.targetId);
      if (link.targetId === hoverId) ids.add(link.sourceId);
    }
    return ids;
  }, [hoverId, layout.links]);

  if (layout.empty) {
    return (
      <p className="py-10 text-center text-sm text-[var(--color-ink-3)]">
        Nothing to chart for this period.
      </p>
    );
  }

  const { width, height, padding } = geometry;
  const money = (v: number) => formatMoney(v, { currency, signDisplay: 'never' });
  const pct = (share: number) => `${(share * 100).toFixed(share < 0.1 ? 1 : 0)}%`;

  const summary =
    `Cash flow: ${money(flow.incomeMinor)} in, ${money(flow.expenseMinor)} out, ` +
    (flow.netMinor >= 0 ? `${money(flow.netMinor)} left over.` : `${money(-flow.netMinor)} drawn from savings.`);

  const isDim = (id: string) => related !== null && !related.has(id);
  // Read off the layout, not off the mode: `both` does not always reach layer 3.
  const lastLayer = Math.max(...layout.nodes.map((n) => n.layer));
  const folded = flow.warnings.find((w) => w.code === 'groups-folded');

  return (
    <figure className="m-0">
      <div className="relative overflow-x-auto">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          role="img"
          aria-labelledby={titleId}
          preserveAspectRatio="xMidYMid meet"
          className="w-full"
          style={{ minWidth: 640 }}
        >
          <title id={titleId}>{summary}</title>

          {/* Ribbons first, so the node bars and labels paint over them. */}
          <g>
            {layout.links.map((link) => (
              <path
                key={link.id}
                // Distinguishes a ribbon from the icon paths inside the labels,
                // which the e2e palette check would otherwise read as unpainted.
                className="sankey-ribbon"
                d={link.path}
                fill={fillFor(link.colorSlot)}
                fillOpacity={1}
                opacity={isDim(link.sourceId) && isDim(link.targetId) ? DIM_OPACITY : 1}
                style={{ transition: 'opacity 120ms' }}
              />
            ))}
          </g>

          <g>
            {layout.nodes.map((node) => (
              <rect
                key={node.id}
                x={node.x}
                y={node.y}
                width={node.w}
                height={node.h}
                rx={2}
                fill={fillFor(node.colorSlot)}
                opacity={isDim(node.id) ? DIM_OPACITY : 1}
              />
            ))}
          </g>

          <g>
            {placeLabels(layout.nodes, lastLayer + 1).map(({ node, showDetail, top, drifted }) => {
              const isLast = node.layer === lastLayer;
              /*
               * Label side, matching how a Sankey is conventionally read: the
               * first column labels outward to the left, the last outward to
               * the right, and every middle column labels to the LEFT of its
               * own node so the text sits in the gutter it just crossed. The
               * hub is the exception — it labels rightward, at the far end of
               * that same gutter, so the two never collide.
               */
              const anchorEnd = node.kind !== 'income-hub' && !isLast;
              const x = anchorEnd ? node.x - 8 : node.x + node.w + 8;
              const midY = node.y + node.h / 2;
              // Baseline of the first text line; the block runs `top`..`top+h`.
              const baseline = top + (showDetail ? 10 : 11);
              const Glyph = iconFor(node.icon);

              return (
                <g key={`label-${node.id}`} opacity={isDim(node.id) ? DIM_OPACITY : 1}>
                  {drifted && (
                    <line
                      x1={anchorEnd ? node.x : node.x + node.w}
                      y1={midY}
                      x2={anchorEnd ? x + 3 : x - 3}
                      y2={top + (showDetail ? LABEL_H_DETAIL : LABEL_H_PLAIN) / 2}
                      stroke="var(--color-ink-3)"
                      strokeWidth={1}
                    />
                  )}
                  <g
                    transform={`translate(0 ${baseline})`}
                    /*
                     * Middle-column labels sit over the ribbons they describe, so
                     * they carry a surface-coloured outline. Without it, dark text
                     * on a saturated band is unreadable — and these are the very
                     * labels the low-contrast palette slots depend on.
                     */
                    style={{ paintOrder: 'stroke', stroke: 'var(--color-surface)', strokeWidth: 3 }}
                  >
                    {node.icon && !anchorEnd && showDetail && (
                      <g transform={`translate(${x} -11)`} color="var(--color-ink-2)">
                        <Glyph size={13} aria-hidden />
                      </g>
                    )}
                    <text
                      x={anchorEnd ? x : x + (node.icon && showDetail ? 18 : 0)}
                      textAnchor={anchorEnd ? 'end' : 'start'}
                      fontSize={showDetail ? 13 : 11}
                      fill="var(--color-ink)"
                    >
                      {node.label}
                    </text>
                    {showDetail && (
                      <text
                        x={x}
                        y={15}
                        textAnchor={anchorEnd ? 'end' : 'start'}
                        fontSize={11}
                        fill="var(--color-ink-2)"
                        className="tnum"
                      >
                        {money(node.valueMinor)} · {pct(node.share)}
                      </text>
                    )}
                  </g>
                </g>
              );
            })}
          </g>

          {/* Hit targets are wider than the bars, matching TrendChart's pattern. */}
          <g>
            {layout.nodes.map((node) => (
              <rect
                key={`hit-${node.id}`}
                x={Math.max(0, node.x - (node.layer === 0 ? padding.left : 0))}
                y={node.y}
                width={node.w + (node.layer === 0 ? padding.left : padding.right)}
                height={Math.max(node.h, 12)}
                fill="transparent"
                tabIndex={0}
                role={onSelectNode ? 'button' : 'img'}
                aria-label={`${node.label}: ${money(node.valueMinor)}, ${pct(node.share)} of the total`}
                style={{ cursor: onSelectNode ? 'pointer' : 'default' }}
                onMouseEnter={() => setHoverId(node.id)}
                onMouseLeave={() => setHoverId((h) => (h === node.id ? null : h))}
                onFocus={() => setHoverId(node.id)}
                onBlur={() => setHoverId(null)}
                onClick={() => onSelectNode?.(node)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelectNode?.(node);
                  }
                }}
              />
            ))}
          </g>

          {selectedNodeId &&
            layout.nodes
              .filter((n) => n.id === selectedNodeId)
              .map((n) => (
                <rect
                  key={`sel-${n.id}`}
                  x={n.x - 2}
                  y={n.y - 2}
                  width={n.w + 4}
                  height={n.h + 4}
                  rx={4}
                  fill="none"
                  stroke="var(--color-brand)"
                  strokeWidth={2}
                />
              ))}
        </svg>
      </div>

      <figcaption className="mt-3 space-y-1.5 px-1 text-xs text-[var(--color-ink-3)]">
        {/*
         * Say what "Other" swallowed. A band that quietly absorbs categories
         * reads as a complete picture when it isn't; the table view lists them
         * individually, and this is the pointer to it.
         */}
        {folded && (
          <p>
            <strong className="font-medium text-[var(--color-ink-2)]">Other</strong> holds{' '}
            {folded.count} {folded.count === 1 ? 'category' : 'categories'} too small to draw at
            this scale, worth {money(folded.intoMinor)} together. The table lists them by name.
          </p>
        )}
        <p>
        {flow.netMinor >= 0 ? (
          <>
            <strong className="font-medium text-[var(--color-ink-2)]">Left over</strong> is income you
            did not spend in this period. It is not the same as the Savings category — money you
            deliberately categorise as Savings is a band of its own, and money moved between your own
            accounts is a transfer and counted as neither.
          </>
        ) : (
          <>
            <strong className="font-medium text-[var(--color-ink-2)]">From savings or credit</strong>{' '}
            is the amount you spent beyond what came in this period. Transfers between your own
            accounts are excluded from both sides.
          </>
        )}
        </p>
      </figcaption>
    </figure>
  );
}

/**
 * The table view.
 *
 * Not a fallback — a requirement. Three of the eight light-mode slots sit under
 * 3:1 contrast against white, and a band under 14px tall carries no label at
 * all, so an accessible reading of the same data has to exist somewhere. It is
 * also the default on narrow screens, where the diagram's labels cannot fit.
 */
export function CashFlowTable({ flow, currency = 'USD' }: { flow: CashFlow; currency?: string }) {
  const money = (v: number) => formatMoney(v, { currency, signDisplay: 'never' });
  const nodeById = useMemo(() => new Map(flow.nodes.map((n) => [n.id, n])), [flow.nodes]);

  if (flow.links.length === 0) {
    return (
      <p className="py-10 text-center text-sm text-[var(--color-ink-3)]">
        Nothing to show for this period.
      </p>
    );
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <caption className="sr-only">
          Cash flow from {flow.range.from} to {flow.range.to}
        </caption>
        <thead>
          <tr className="border-b border-[var(--color-line)] text-left text-xs text-[var(--chart-muted)]">
            <th scope="col" className="px-2 py-2 font-medium">From</th>
            <th scope="col" className="px-2 py-2 font-medium">To</th>
            <th scope="col" className="px-2 py-2 text-right font-medium">Amount</th>
            <th scope="col" className="px-2 py-2 text-right font-medium">Share</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-[var(--color-line)]">
          {flow.links.map((link) => {
            const source = nodeById.get(link.sourceId);
            const target = nodeById.get(link.targetId);
            return (
              <tr key={link.id}>
                <td className="max-w-0 truncate px-2 py-2">{source?.label ?? link.sourceId}</td>
                <td className="max-w-0 truncate px-2 py-2">
                  <span className="flex items-center gap-1.5">
                    <span
                      aria-hidden
                      className={cn('h-2 w-2 shrink-0 rounded-full')}
                      style={{ backgroundColor: fillFor(link.colorSlot) }}
                    />
                    <span className="truncate">{target?.label ?? link.targetId}</span>
                  </span>
                </td>
                <td className="px-2 py-2 text-right font-medium tnum">{money(link.valueMinor)}</td>
                <td className="px-2 py-2 text-right tnum text-[var(--color-ink-2)]">
                  {flow.totalMinor === 0
                    ? '—'
                    : `${((link.valueMinor / flow.totalMinor) * 100).toFixed(1)}%`}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
