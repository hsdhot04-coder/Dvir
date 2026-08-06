/**
 * Sankey geometry. Pure: a CashFlow plus a box, out come coordinates and paths.
 *
 * No DOM, no React, no colour — the component maps `colorSlot` onto CSS custom
 * properties so the palette swaps with the theme.
 *
 * Two properties this module exists to guarantee, both of which have tests:
 *
 *   1. **Band heights stay exactly proportional to value.** There is no minimum
 *      node height. A clamp would make the bands stop summing to the plot
 *      height, so a tiny category would be drawn larger than it is — a quiet
 *      lie. Small entries are folded into "Other" upstream instead, where the
 *      user can see it happened.
 *   2. **One global scale across every layer.** Because buildCashFlow makes
 *      every layer sum to the same total, a single scale keeps layers directly
 *      comparable. Scaling each layer to fit would let a three-band layer
 *      inflate against a nine-band one — the same trap a dual y-axis sets.
 */

import type { CashFlow, FlowLink, FlowNode } from './cashflow';

export interface SankeyGeometry {
  width: number;
  height: number;
  padding: { top: number; right: number; bottom: number; left: number };
  /** Thickness of a node's bar along the flow axis. */
  nodeWidth: number;
  /** Vertical gap between bands within a layer. */
  nodePad: number;
  /** 0..1. Control-point placement; 0.5 puts them at the layer midpoint. */
  curvature: number;
}

export const DEFAULT_GEOMETRY: SankeyGeometry = {
  width: 1000,
  // Tall enough that a band at the 1.5% legibility floor buildCashFlow folds
  // below still clears a line of text once the column gaps are taken out.
  height: 540,
  // Generous side padding: the first and last columns label outward, and a
  // clipped "Rent / Mortgage $4,500 · 24%" is worse than a narrower plot.
  padding: { top: 16, right: 180, bottom: 16, left: 170 },
  nodeWidth: 12,
  nodePad: 8,
  curvature: 0.5,
};

export interface LaidOutNode extends FlowNode {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface LaidOutLink extends FlowLink {
  path: string;
  /** Thickness of the ribbon; identical at both ends. */
  thickness: number;
  sourceY: number;
  targetY: number;
}

export interface SankeyLayout {
  nodes: LaidOutNode[];
  links: LaidOutLink[];
  geometry: SankeyGeometry;
  /** Minor units per pixel of height. */
  scale: number;
  /** True when nothing could be laid out. */
  empty: boolean;
}

/** Ribbons thinner than this cannot afford the 1px inset that separates them. */
const MIN_INSETTABLE_THICKNESS = 4;

export function layoutSankey(flow: CashFlow, geom: SankeyGeometry = DEFAULT_GEOMETRY): SankeyLayout {
  const { width, height, padding, nodeWidth, nodePad, curvature } = geom;

  if (flow.nodes.length === 0 || flow.totalMinor === 0) {
    return { nodes: [], links: [], geometry: geom, scale: 0, empty: true };
  }

  const plotW = width - padding.left - padding.right;
  const plotH = height - padding.top - padding.bottom;

  // Group nodes by layer, preserving the order buildCashFlow assigned.
  const layers = new Map<number, FlowNode[]>();
  for (const node of flow.nodes) {
    const bucket = layers.get(node.layer);
    if (bucket) bucket.push(node);
    else layers.set(node.layer, [node]);
  }
  for (const [, bucket] of layers) bucket.sort((a, b) => a.order - b.order);

  // The busiest layer determines how much height the gaps consume, and one
  // scale is then shared by all of them.
  const maxNodesInLayer = Math.max(...[...layers.values()].map((l) => l.length));
  const gapTotal = (maxNodesInLayer - 1) * nodePad;
  const usableH = Math.max(1, plotH - gapTotal);
  const scale = usableH / flow.totalMinor;

  /*
   * The layer count comes from what was actually emitted, not from the mode's
   * nominal depth. In `both` mode nothing is guaranteed to reach layer 3 — a
   * group only splits when the breakdown is legible — and reserving a column for
   * an empty layer would squeeze the whole diagram into two thirds of the width
   * and strand its labels in the middle.
   */
  const layerCount = Math.max(...flow.nodes.map((n) => n.layer)) + 1;
  const layerGap = layerCount > 1 ? (plotW - layerCount * nodeWidth) / (layerCount - 1) : 0;
  const xOf = (layer: number) => padding.left + layer * (nodeWidth + layerGap);

  const laidOut: LaidOutNode[] = [];
  const byId = new Map<string, LaidOutNode>();

  for (const [layer, bucket] of [...layers.entries()].sort((a, b) => a[0] - b[0])) {
    const bandsH = bucket.reduce((sum, n) => sum + n.valueMinor * scale, 0);
    const gaps = (bucket.length - 1) * nodePad;
    // Each layer is centred, so a short layer reads as balanced rather than
    // top-aligned against a full one.
    let y = padding.top + (plotH - (bandsH + gaps)) / 2;

    for (const node of bucket) {
      const h = node.valueMinor * scale;
      const placed: LaidOutNode = { ...node, x: xOf(layer), y, w: nodeWidth, h };
      laidOut.push(placed);
      byId.set(node.id, placed);
      y += h + nodePad;
    }
  }

  const links: LaidOutLink[] = flow.links.map((link) => {
    const source = byId.get(link.sourceId);
    const target = byId.get(link.targetId);
    if (!source || !target) {
      return { ...link, path: '', thickness: 0, sourceY: 0, targetY: 0 };
    }

    const thickness = link.valueMinor * scale;
    // A 1px inset top and bottom gives the 2px surface gap this project's charts
    // use between adjacent fills. Ribbons too thin to afford it are drawn solid,
    // otherwise they would vanish. The inset is purely visual — sourceY/targetY
    // below report where the flow ACTUALLY attaches, so callers and tests reason
    // about the true band, not the drawn one.
    const inset = thickness >= MIN_INSETTABLE_THICKNESS ? 1 : 0;

    const sourceY = source.y + link.sourceOffsetMinor * scale;
    const targetY = target.y + link.targetOffsetMinor * scale;

    const y0a = sourceY + inset;
    const y0b = sourceY + thickness - inset;
    const y1a = targetY + inset;
    const y1b = targetY + thickness - inset;

    const x0 = source.x + source.w;
    const x1 = target.x;
    const c0 = x0 + (x1 - x0) * curvature;
    const c1 = x1 - (x1 - x0) * curvature;

    // Closed ribbon: top edge left-to-right, down the far end, bottom edge back.
    const path =
      `M${round(x0)},${round(y0a)}` +
      `C${round(c0)},${round(y0a)} ${round(c1)},${round(y1a)} ${round(x1)},${round(y1a)}` +
      `L${round(x1)},${round(y1b)}` +
      `C${round(c1)},${round(y1b)} ${round(c0)},${round(y0b)} ${round(x0)},${round(y0b)}` +
      'Z';

    return { ...link, path, thickness, sourceY, targetY };
  });

  return { nodes: laidOut, links, geometry: geom, scale, empty: false };
}

function round(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * Count ribbon crossings. A test helper, but it lives here so the invariant is
 * documented next to the layout that guarantees it.
 *
 * The flow graph is a TREE rooted at the hub — every node has exactly one
 * parent — so ordering children contiguously beneath their parent yields zero
 * crossings by construction. That is why there is no barycenter-sweep pass:
 * there is nothing left for it to improve, and a sweep would introduce
 * iteration counts and tie-breaks that make the output harder to pin down in
 * tests.
 */
export function countCrossings(layout: SankeyLayout): number {
  let crossings = 0;
  const links = layout.links.filter((l) => l.path !== '');

  for (let i = 0; i < links.length; i++) {
    for (let j = i + 1; j < links.length; j++) {
      const a = links[i]!;
      const b = links[j]!;
      // Only links spanning the same pair of layers can cross.
      const aSource = layout.nodes.find((n) => n.id === a.sourceId);
      const bSource = layout.nodes.find((n) => n.id === b.sourceId);
      if (!aSource || !bSource || aSource.layer !== bSource.layer) continue;
      if ((a.sourceY - b.sourceY) * (a.targetY - b.targetY) < 0) crossings++;
    }
  }
  return crossings;
}

/** Total band height in a layer, for proportionality assertions. */
export function layerHeight(layout: SankeyLayout, layer: number): number {
  return layout.nodes.filter((n) => n.layer === layer).reduce((sum, n) => sum + n.h, 0);
}
