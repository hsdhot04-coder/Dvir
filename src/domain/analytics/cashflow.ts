/**
 * Cash-flow model for the Sankey diagram.
 *
 * Pure: transactions in, nodes and links out. No geometry (see sankey.ts), no
 * DOM, no DB.
 *
 * The whole point of this module is that **the diagram must not lie**. A Sankey
 * asserts conservation — what flows in equals what flows out — and real income
 * never equals real expenses. Rather than fudging the bands, one compensating
 * node absorbs the difference, so every layer sums to exactly the same total and
 * every number matches what the dashboard reports for the same period.
 */

import type { Category, Minor, Transaction, Uuid } from '../types';
import {
  categoryMap,
  countable,
  sumTally,
  tallyExpenses,
  tallyIncome,
  type DateRange,
  type Tally,
} from './summary';

export type SankeyMode = 'groups' | 'categories' | 'both';

export type FlowNodeKind =
  | 'income-source'
  | 'income-hub'
  | 'expense-group'
  | 'expense-leaf'
  | 'net-sink'
  | 'drawdown-source';

export interface FlowNode {
  id: string;
  kind: FlowNodeKind;
  label: string;
  categoryId?: Uuid;
  icon?: string;
  /** Always > 0. Zero-value nodes are never emitted — a zero band is a lie. */
  valueMinor: Minor;
  layer: number;
  /** Index within the layer, top to bottom. */
  order: number;
  /**
   * 1..8, or null for the hub and the synthetic nodes.
   *
   * See sankey palette notes: the eight hues are only colour-blind-safe for
   * pairs that are ADJACENT in the palette, so the expense-group layer must be
   * stacked in slot order. `order` and `colorSlot` therefore rise together.
   */
  colorSlot: number | null;
  /** valueMinor / totalMinor, 0..1. */
  share: number;
  /** Layer-3 only: the group this leaf hangs off. */
  parentCategoryId?: Uuid;
}

export interface FlowLink {
  id: string;
  sourceId: string;
  targetId: string;
  valueMinor: Minor;
  colorSlot: number | null;
  /** Stacking offset at the source node's outgoing edge, in minor units. */
  sourceOffsetMinor: Minor;
  /** Stacking offset at the target node's incoming edge, in minor units. */
  targetOffsetMinor: Minor;
}

export type FlowWarning =
  | { code: 'empty' }
  | { code: 'no-income' }
  | { code: 'groups-folded'; count: number; intoMinor: Minor }
  | { code: 'category-net-refund'; categoryId: Uuid }
  | { code: 'leaf-truncated'; categoryId: Uuid }
  /** Its subcategories were all too small to draw, so it stops at the group. */
  | { code: 'group-not-split'; categoryId: Uuid };

export interface CashFlow {
  range: DateRange;
  mode: SankeyMode;
  nodes: FlowNode[];
  links: FlowLink[];
  layerCount: number;
  incomeMinor: Minor;
  expenseMinor: Minor;
  /** income - expense, signed. */
  netMinor: Minor;
  /** max(income, expense). EVERY layer sums to this. */
  totalMinor: Minor;
  /** net / income, or null when there was no income to divide by. */
  savingsRate: number | null;
  warnings: FlowWarning[];
}

export interface BuildCashFlowOptions {
  categories: readonly Category[];
  mode?: SankeyMode;
  /** Groups below this share of the total fold into the "Other" band. */
  minShare?: number;
  /** Maximum distinctly-coloured groups. Beyond this, the tail folds. */
  maxSlots?: number;
  /** Share of the total a leaf must reach to be drawn separately. */
  minLeafShare?: number;
}

export const HUB_ID = 'hub';
export const OTHER_GROUP_ID = 'grp:other';
export const NET_SINK_ID = 'sink:net';
export const DRAWDOWN_ID = 'src:drawdown';

/**
 * Legibility floor: the share of the total a band must reach to be drawn.
 *
 * Band heights are exactly proportional and there is deliberately no
 * minimum-height clamp, so this number is really a pixel height in disguise. At
 * the geometry this chart ships with, roughly 400px of plot across eight or nine
 * bands, 1.5% is about six pixels — already below a line of text, and the floor
 * under which a band cannot carry its own name.
 *
 * Anything below it folds: an expense group into the labelled "Other" band, a
 * leaf into its group's `<Group> other` remainder or back into the group itself.
 * No money is lost either way — the fold is visible and named, whereas an
 * anonymous three-pixel stripe tells the reader nothing and an unlabelled leaf
 * looks like a rendering fault.
 *
 * Both floors are one number on purpose: they answer the same question.
 */
const DEFAULT_MIN_SHARE = 0.015;
const DEFAULT_MIN_LEAF_SHARE = DEFAULT_MIN_SHARE;
const DEFAULT_MAX_SLOTS = 8;

/**
 * "Left over", not "Savings".
 *
 * The seeded category set already contains a `Savings` category of kind
 * expense. If money you deliberately categorise as Savings and money you simply
 * did not spend both appeared as bands called "Savings", it would read as double
 * counting. It isn't — one is categorised outflow, the other is uncommitted
 * surplus — but the chart cannot explain that on its own, hence the distinct
 * names and the footnote the component renders.
 */
const NET_SINK_LABEL = 'Left over';
const DRAWDOWN_LABEL = 'From savings or credit';

interface Bucket {
  categoryId: Uuid;
  category: Category | undefined;
  valueMinor: Minor;
  sortOrder: number;
}

function bucketsFrom(tally: Map<Uuid, Tally>, cats: Map<Uuid, Category>): Bucket[] {
  const out: Bucket[] = [];
  for (const [categoryId, t] of tally) {
    if (t.spentMinor <= 0) continue;
    const category = cats.get(categoryId);
    out.push({
      categoryId,
      category,
      valueMinor: t.spentMinor,
      sortOrder: category?.sortOrder ?? Number.MAX_SAFE_INTEGER,
    });
  }
  return out;
}

/** Stable ordering used everywhere: declared order, then id so ties are total. */
function bySortOrder(a: Bucket, b: Bucket): number {
  return a.sortOrder - b.sortOrder || a.categoryId.localeCompare(b.categoryId);
}

function byValueDesc(a: Bucket, b: Bucket): number {
  return b.valueMinor - a.valueMinor || bySortOrder(a, b);
}

/**
 * Fold the small tail into a single "Other" bucket.
 *
 * Done BEFORE layout, deliberately. The alternative — a minimum band height at
 * render time — would make the bands stop summing to the plot height, which is
 * exactly the sort of quiet lie this codebase keeps failing loudly instead.
 */
function foldTail(
  buckets: Bucket[],
  totalMinor: Minor,
  minShare: number,
  maxSlots: number,
): { kept: Bucket[]; foldedMinor: Minor; foldedCount: number } {
  const byValue = [...buckets].sort(byValueDesc);
  const kept: Bucket[] = [];
  let foldedMinor = 0;
  let foldedCount = 0;

  byValue.forEach((b, index) => {
    const tooSmall = totalMinor > 0 && b.valueMinor / totalMinor < minShare;
    const pastSlots = index >= maxSlots;
    if (tooSmall || pastSlots) {
      foldedMinor += b.valueMinor;
      foldedCount += 1;
    } else {
      kept.push(b);
    }
  });

  return { kept, foldedMinor, foldedCount };
}

/** Children of a category, or the category itself when it has none. */
function leavesOf(parentId: Uuid, cats: Map<Uuid, Category>): Uuid[] {
  const children: Uuid[] = [];
  for (const [, c] of cats) if (c.parentId === parentId) children.push(c.id);
  return children.length > 0 ? children : [parentId];
}

export function buildCashFlow(
  txns: readonly Transaction[],
  range: DateRange,
  opts: BuildCashFlowOptions,
): CashFlow {
  const mode = opts.mode ?? 'both';
  const minShare = opts.minShare ?? DEFAULT_MIN_SHARE;
  const maxSlots = opts.maxSlots ?? DEFAULT_MAX_SLOTS;
  const minLeafShare = opts.minLeafShare ?? DEFAULT_MIN_LEAF_SHARE;

  const cats = categoryMap(opts.categories);
  const rows = countable(txns, cats);
  const warnings: FlowWarning[] = [];

  // Groups are authoritative for expenses — the same numbers the dashboard's
  // category breakdown shows.
  const groupTally = tallyExpenses(rows, range, cats, { level: 'group' });
  const leafTally = tallyExpenses(rows, range, cats, { level: 'leaf' });
  const incomeLevel = mode === 'groups' ? 'group' : 'leaf';
  const incomeTally = tallyIncome(rows, range, cats, { level: incomeLevel });

  for (const [categoryId, t] of groupTally) {
    if (t.spentMinor === 0 && t.count > 0) warnings.push({ code: 'category-net-refund', categoryId });
  }

  const expenseMinor = sumTally(groupTally);
  const incomeMinor = sumTally(incomeTally);
  const totalMinor = Math.max(incomeMinor, expenseMinor);
  const netMinor = incomeMinor - expenseMinor;

  if (totalMinor === 0) {
    return {
      range,
      mode,
      nodes: [],
      links: [],
      layerCount: mode === 'both' ? 4 : 3,
      incomeMinor: 0,
      expenseMinor: 0,
      netMinor: 0,
      totalMinor: 0,
      savingsRate: null,
      warnings: [{ code: 'empty' }],
    };
  }
  if (incomeMinor === 0) warnings.push({ code: 'no-income' });

  const nodes: FlowNode[] = [];
  const links: FlowLink[] = [];
  const share = (v: Minor) => v / totalMinor;

  // ---------------------------------------------------------------- layer 0
  const incomeBuckets = bucketsFrom(incomeTally, cats).sort(bySortOrder);
  let order = 0;
  for (const b of incomeBuckets) {
    nodes.push({
      id: `inc:${b.categoryId}`,
      kind: 'income-source',
      label: b.category?.name ?? 'Income',
      categoryId: b.categoryId,
      icon: b.category?.icon,
      valueMinor: b.valueMinor,
      layer: 0,
      order: order++,
      colorSlot: null,
      share: share(b.valueMinor),
    });
  }

  // Expenses exceeded income: the difference came from somewhere, and saying so
  // is what keeps the diagram balanced and truthful.
  if (expenseMinor > incomeMinor) {
    nodes.push({
      id: DRAWDOWN_ID,
      kind: 'drawdown-source',
      label: DRAWDOWN_LABEL,
      valueMinor: expenseMinor - incomeMinor,
      layer: 0,
      order: order++,
      colorSlot: null,
      share: share(expenseMinor - incomeMinor),
    });
  }

  // ---------------------------------------------------------------- layer 1
  nodes.push({
    id: HUB_ID,
    kind: 'income-hub',
    label: 'Income',
    valueMinor: totalMinor,
    layer: 1,
    order: 0,
    colorSlot: null,
    share: 1,
  });

  // ---------------------------------------------------------------- layer 2
  const expenseLevel = mode === 'categories' ? 'leaf' : 'group';
  const expenseSource = expenseLevel === 'leaf' ? leafTally : groupTally;
  const rawExpenseBuckets = bucketsFrom(expenseSource, cats);
  const { kept, foldedMinor, foldedCount } = foldTail(
    rawExpenseBuckets,
    totalMinor,
    minShare,
    maxSlots,
  );
  if (foldedCount > 0) {
    warnings.push({ code: 'groups-folded', count: foldedCount, intoMinor: foldedMinor });
  }

  /*
   * Sorted by the category's declared order — NEVER by value.
   *
   * This is the colour-safety guarantee, not a cosmetic choice. Slots are handed
   * out in this order, so slot order == top-to-bottom order, so every pair of
   * bands that physically touch is a palette-ADJACENT pair. Adjacent pairs clear
   * the colour-vision separation gate; arbitrary pairs from the same eight hues
   * do not (green vs orange measures ΔE 3.2, effectively identical to a
   * protanope). Re-sorting this list by value silently breaks that with no
   * visible symptom. There is a test asserting colorSlot rises with order.
   */
  const expenseBuckets = [...kept].sort(bySortOrder);

  order = 0;
  let slot = 0;
  const groupNodeIds = new Map<Uuid, string>();

  for (const b of expenseBuckets) {
    slot += 1;
    const id = `grp:${b.categoryId}`;
    groupNodeIds.set(b.categoryId, id);
    nodes.push({
      id,
      kind: 'expense-group',
      label: b.category?.name ?? 'Uncategorized',
      categoryId: b.categoryId,
      icon: b.category?.icon,
      valueMinor: b.valueMinor,
      layer: 2,
      order: order++,
      colorSlot: slot,
      share: share(b.valueMinor),
    });
  }

  if (foldedMinor > 0) {
    nodes.push({
      id: OTHER_GROUP_ID,
      kind: 'expense-group',
      label: 'Other',
      valueMinor: foldedMinor,
      layer: 2,
      order: order++,
      colorSlot: null,
      share: share(foldedMinor),
    });
  }

  if (incomeMinor > expenseMinor) {
    nodes.push({
      id: NET_SINK_ID,
      kind: 'net-sink',
      label: NET_SINK_LABEL,
      valueMinor: incomeMinor - expenseMinor,
      layer: 2,
      order: order++,
      colorSlot: null,
      share: share(incomeMinor - expenseMinor),
    });
  }

  // ---------------------------------------------------------------- layer 3
  if (mode === 'both') {
    for (const b of expenseBuckets) {
      const parentNodeId = groupNodeIds.get(b.categoryId)!;
      const leafIds = leavesOf(b.categoryId, cats);

      /*
       * The group total is authoritative and the leaves must fit inside it.
       *
       * Flooring each leaf independently can overshoot: if Coffee nets -$50 and
       * Fast Food +$100, the leaves sum to $100 while the group floors to $50.
       * Emitting both would break conservation and make the diagram contradict
       * the dashboard. So leaves are filled against a running remainder.
       */
      let remaining = b.valueMinor;
      const leafBuckets = leafIds
        .filter((id) => id !== b.categoryId)
        .map((id) => ({
          categoryId: id,
          category: cats.get(id),
          valueMinor: Math.max(0, leafTally.get(id)?.spentMinor ?? 0),
          sortOrder: cats.get(id)?.sortOrder ?? Number.MAX_SAFE_INTEGER,
        }))
        // Too thin to draw as its own band; its value stays with the group.
        .filter((l) => l.valueMinor > 0 && share(l.valueMinor) >= minLeafShare)
        .sort(byValueDesc);

      const parentSlot = nodeById(nodes, parentNodeId)?.colorSlot ?? null;
      const staged: FlowNode[] = [];

      for (const leaf of leafBuckets) {
        if (remaining <= 0) break;
        const value = Math.min(leaf.valueMinor, remaining);
        if (value < leaf.valueMinor) {
          warnings.push({ code: 'leaf-truncated', categoryId: leaf.categoryId });
        }
        remaining -= value;
        staged.push({
          id: `leaf:${leaf.categoryId}`,
          kind: 'expense-leaf',
          label: leaf.category?.name ?? 'Uncategorized',
          categoryId: leaf.categoryId,
          parentCategoryId: b.categoryId,
          icon: leaf.category?.icon,
          valueMinor: value,
          layer: 3,
          order: 0,
          colorSlot: parentSlot,
          share: share(value),
        });
      }

      /*
       * Whatever is left is spend booked directly on the parent, plus anything
       * that fell under the legibility floor above.
       */
      if (remaining > 0 && staged.length > 0) {
        staged.push({
          id: `leaf:${b.categoryId}:other`,
          kind: 'expense-leaf',
          label: `${b.category?.name ?? ''} other`.trim(),
          categoryId: b.categoryId,
          parentCategoryId: b.categoryId,
          icon: b.category?.icon,
          valueMinor: remaining,
          layer: 3,
          order: 0,
          colorSlot: parentSlot,
          share: share(remaining),
        });
      }

      /*
       * A group only expands when the breakdown says something.
       *
       * One layer-3 node under a group is either that group's own name repeated
       * at its own value, or "<Group> other" carrying nearly all of it — both
       * read as a duplicate rather than as a breakdown, and both cost a full
       * column of width to say nothing. Such a group TERMINATES at layer 2
       * instead. The last layer is ragged by design; Monarch's own chart ends
       * Savings early the same way.
       */
      if (staged.length >= 2) {
        let leafOrder = 0;
        for (const node of staged) nodes.push({ ...node, order: leafOrder++ });
      } else if (staged.length === 1) {
        warnings.push({ code: 'group-not-split', categoryId: b.categoryId });
      }
    }
  }

  // ------------------------------------------------------------------ links
  // Layer 0 -> hub
  let hubInOffset = 0;
  for (const node of nodes.filter((n) => n.layer === 0).sort((a, b) => a.order - b.order)) {
    links.push({
      id: `${node.id}->${HUB_ID}`,
      sourceId: node.id,
      targetId: HUB_ID,
      valueMinor: node.valueMinor,
      colorSlot: null,
      sourceOffsetMinor: 0,
      targetOffsetMinor: hubInOffset,
    });
    hubInOffset += node.valueMinor;
  }

  // hub -> layer 2
  let hubOutOffset = 0;
  for (const node of nodes.filter((n) => n.layer === 2).sort((a, b) => a.order - b.order)) {
    links.push({
      id: `${HUB_ID}->${node.id}`,
      sourceId: HUB_ID,
      targetId: node.id,
      valueMinor: node.valueMinor,
      colorSlot: node.colorSlot,
      sourceOffsetMinor: hubOutOffset,
      targetOffsetMinor: 0,
    });
    hubOutOffset += node.valueMinor;
  }

  // layer 2 -> layer 3
  if (mode === 'both') {
    for (const group of nodes.filter((n) => n.layer === 2 && n.categoryId)) {
      let offset = 0;
      const children = nodes
        .filter((n) => n.layer === 3 && belongsTo(n, group))
        .sort((a, b) => a.order - b.order);
      for (const leaf of children) {
        links.push({
          id: `${group.id}->${leaf.id}`,
          sourceId: group.id,
          targetId: leaf.id,
          valueMinor: leaf.valueMinor,
          colorSlot: group.colorSlot,
          sourceOffsetMinor: offset,
          targetOffsetMinor: 0,
        });
        offset += leaf.valueMinor;
      }
    }
  }

  return {
    range,
    mode,
    nodes,
    links,
    layerCount: mode === 'both' ? 4 : 3,
    incomeMinor,
    expenseMinor,
    netMinor,
    totalMinor,
    // Not 0, and not -Infinity: with no income there is no rate to report.
    savingsRate: incomeMinor === 0 ? null : netMinor / incomeMinor,
    warnings,
  };
}

function nodeById(nodes: readonly FlowNode[], id: string): FlowNode | undefined {
  for (const n of nodes) if (n.id === id) return n;
  return undefined;
}

function belongsTo(leaf: FlowNode, group: FlowNode): boolean {
  return group.categoryId !== undefined && leaf.parentCategoryId === group.categoryId;
}
