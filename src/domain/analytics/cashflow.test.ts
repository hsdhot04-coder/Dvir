import { describe, it, expect, beforeEach } from 'vitest';
import {
  buildCashFlow,
  DRAWDOWN_ID,
  HUB_ID,
  NET_SINK_ID,
  OTHER_GROUP_ID,
  type CashFlow,
  type SankeyMode,
} from './cashflow';
import { summarizeMonth, monthRange } from './summary';
import { CAT, makeCategory, makeTransaction, resetFactories, standardCategories } from '@/test/factories';
import type { Category, Transaction } from '@/domain/types';

const categories = standardCategories();
const RANGE = monthRange('2026-03');

beforeEach(resetFactories);

function build(
  txns: Transaction[],
  mode: SankeyMode = 'both',
  cats: Category[] = categories,
): CashFlow {
  return buildCashFlow(txns, RANGE, { categories: cats, mode });
}

function layerTotal(flow: CashFlow, layer: number): number {
  return flow.nodes.filter((n) => n.layer === layer).reduce((s, n) => s + n.valueMinor, 0);
}

/**
 * Assert the diagram conserves flow.
 *
 * Layers 0-2 must each sum to totalMinor. Layer 3 is deliberately RAGGED: the
 * "Left over" sink and the folded "Other" bucket have no children, so they
 * terminate at layer 2 — the same way Monarch's own chart shows Savings ending
 * early while Housing continues into Mortgage. So layer 3 sums to the total of
 * exactly those layer-2 nodes that do have leaves.
 */
function expectBalanced(flow: CashFlow): void {
  expect(layerTotal(flow, 0)).toBe(flow.totalMinor);
  expect(layerTotal(flow, 1)).toBe(flow.totalMinor);
  expect(layerTotal(flow, 2)).toBe(flow.totalMinor);

  if (flow.mode === 'both') {
    const parented = new Set(flow.nodes.filter((n) => n.layer === 3).map((n) => n.parentCategoryId));
    const expected = flow.nodes
      .filter((n) => n.layer === 2 && n.categoryId && parented.has(n.categoryId))
      .reduce((s, n) => s + n.valueMinor, 0);
    expect(layerTotal(flow, 3)).toBe(expected);
  }
}

const basic = () => [
  makeTransaction({ postedDate: '2026-03-01', amountMinor: 500000, categoryId: CAT.income }),
  makeTransaction({ postedDate: '2026-03-05', amountMinor: -100000, categoryId: CAT.groceries }),
  makeTransaction({ postedDate: '2026-03-08', amountMinor: -60000, categoryId: CAT.dining }),
  makeTransaction({ postedDate: '2026-03-09', amountMinor: -40000, categoryId: CAT.coffee }),
];

describe('conservation', () => {
  it('makes every layer sum to the same total', () => {
    const flow = build(basic());
    expectBalanced(flow);
    expect(new Set(flow.nodes.map((n) => n.layer)).size).toBe(4);
  });

  it('sets totalMinor to max(income, expense)', () => {
    const flow = build(basic());
    expect(flow.incomeMinor).toBe(500000);
    expect(flow.expenseMinor).toBe(200000);
    expect(flow.totalMinor).toBe(500000);
    expect(flow.netMinor).toBe(300000);
  });

  it('balances an underspend with a Left over sink and no source', () => {
    const flow = build(basic());
    expect(flow.nodes.find((n) => n.id === NET_SINK_ID)?.valueMinor).toBe(300000);
    expect(flow.nodes.find((n) => n.id === DRAWDOWN_ID)).toBeUndefined();
  });

  it('balances an overspend with a drawdown source and no sink', () => {
    const flow = build([
      makeTransaction({ postedDate: '2026-03-01', amountMinor: 100000, categoryId: CAT.income }),
      makeTransaction({ postedDate: '2026-03-05', amountMinor: -160000, categoryId: CAT.groceries }),
    ]);
    expect(flow.nodes.find((n) => n.id === DRAWDOWN_ID)?.valueMinor).toBe(60000);
    expect(flow.nodes.find((n) => n.id === NET_SINK_ID)).toBeUndefined();
    expectBalanced(flow);
    expect(flow.totalMinor).toBe(160000);
  });

  it('emits neither when income exactly equals expense', () => {
    const flow = build([
      makeTransaction({ postedDate: '2026-03-01', amountMinor: 100000, categoryId: CAT.income }),
      makeTransaction({ postedDate: '2026-03-05', amountMinor: -100000, categoryId: CAT.groceries }),
    ]);
    expect(flow.nodes.find((n) => n.id === NET_SINK_ID)).toBeUndefined();
    expect(flow.nodes.find((n) => n.id === DRAWDOWN_ID)).toBeUndefined();
  });

  it('keeps every link balanced against its endpoints', () => {
    const flow = build(basic());
    for (const node of flow.nodes) {
      const inbound = flow.links.filter((l) => l.targetId === node.id);
      const outbound = flow.links.filter((l) => l.sourceId === node.id);
      if (inbound.length > 0) {
        expect(inbound.reduce((s, l) => s + l.valueMinor, 0)).toBe(node.valueMinor);
      }
      if (outbound.length > 0) {
        expect(outbound.reduce((s, l) => s + l.valueMinor, 0)).toBe(node.valueMinor);
      }
    }
  });

  it('accumulates link offsets to exactly the node value', () => {
    const flow = build(basic());
    const hub = flow.nodes.find((n) => n.id === HUB_ID)!;
    const out = flow.links
      .filter((l) => l.sourceId === HUB_ID)
      .sort((a, b) => a.sourceOffsetMinor - b.sourceOffsetMinor);
    let expected = 0;
    for (const link of out) {
      expect(link.sourceOffsetMinor).toBe(expected);
      expected += link.valueMinor;
    }
    expect(expected).toBe(hub.valueMinor);
  });
});

describe('agreement with the dashboard', () => {
  it('reports the same spend and income as summarizeMonth', () => {
    // If these ever diverge, two screens are describing the same month
    // differently and at least one of them is wrong.
    const txns = [
      ...basic(),
      makeTransaction({ postedDate: '2026-03-12', amountMinor: 15000, categoryId: CAT.groceries }),
      makeTransaction({ postedDate: '2026-03-15', amountMinor: -80000, categoryId: CAT.transfer }),
      makeTransaction({ postedDate: '2026-02-20', amountMinor: -99999, categoryId: CAT.groceries }),
    ];
    const flow = build(txns);
    const summary = summarizeMonth(txns, '2026-03', { categories });
    expect(flow.expenseMinor).toBe(summary.spentMinor);
    expect(flow.incomeMinor).toBe(summary.incomeMinor);
    expect(flow.netMinor).toBe(summary.netMinor);
  });

  it('ignores transfers entirely', () => {
    const withTransfer = build([
      ...basic(),
      makeTransaction({ postedDate: '2026-03-20', amountMinor: -80000, categoryId: CAT.transfer }),
    ]);
    expect(withTransfer.expenseMinor).toBe(build(basic()).expenseMinor);
  });

  it('ignores deleted and excluded rows', () => {
    const flow = build([
      ...basic(),
      makeTransaction({ postedDate: '2026-03-20', amountMinor: -50000, categoryId: CAT.groceries, deletedAt: 1 }),
      makeTransaction({ postedDate: '2026-03-21', amountMinor: -50000, categoryId: CAT.groceries, excluded: true }),
    ]);
    expect(flow.expenseMinor).toBe(200000);
  });

  it('treats a refund as reducing its group, never as income', () => {
    const flow = build([
      makeTransaction({ postedDate: '2026-03-01', amountMinor: 500000, categoryId: CAT.income }),
      makeTransaction({ postedDate: '2026-03-05', amountMinor: -100000, categoryId: CAT.groceries }),
      makeTransaction({ postedDate: '2026-03-09', amountMinor: 30000, categoryId: CAT.groceries }),
    ]);
    expect(flow.incomeMinor).toBe(500000);
    const groceries = flow.nodes.find((n) => n.categoryId === CAT.groceries && n.layer === 2);
    expect(groceries?.valueMinor).toBe(70000);
  });

  it('drops a category whose refunds exceeded its spend', () => {
    // A zero-height band would be a lie; the warning records that it happened.
    const flow = build([
      makeTransaction({ postedDate: '2026-03-01', amountMinor: 500000, categoryId: CAT.income }),
      makeTransaction({ postedDate: '2026-03-05', amountMinor: -10000, categoryId: CAT.groceries }),
      makeTransaction({ postedDate: '2026-03-09', amountMinor: 40000, categoryId: CAT.groceries }),
    ]);
    expect(flow.nodes.find((n) => n.categoryId === CAT.groceries)).toBeUndefined();
    expect(flow.warnings).toContainEqual({ code: 'category-net-refund', categoryId: CAT.groceries });
  });
});

describe('modes', () => {
  it('groups mode has three layers and rolls children up', () => {
    const flow = build(basic(), 'groups');
    expect(flow.layerCount).toBe(3);
    expect(flow.nodes.some((n) => n.layer === 3)).toBe(false);
    const dining = flow.nodes.find((n) => n.categoryId === CAT.dining && n.layer === 2);
    expect(dining?.valueMinor).toBe(100000); // dining 600 + coffee 400
  });

  it('categories mode splits children out at layer 2', () => {
    const flow = build(basic(), 'categories');
    expect(flow.layerCount).toBe(3);
    const coffee = flow.nodes.find((n) => n.categoryId === CAT.coffee && n.layer === 2);
    expect(coffee?.valueMinor).toBe(40000);
  });

  it('both mode puts groups at layer 2 and leaves at layer 3', () => {
    const flow = build(basic(), 'both');
    expect(flow.layerCount).toBe(4);
    const dining = flow.nodes.find((n) => n.categoryId === CAT.dining && n.layer === 2)!;
    const leaves = flow.nodes.filter((n) => n.layer === 3 && n.parentCategoryId === CAT.dining);
    expect(leaves.reduce((s, l) => s + l.valueMinor, 0)).toBe(dining.valueMinor);
  });

  it('emits a "<Group> other" leaf for spend booked on the parent itself', () => {
    const flow = build(basic(), 'both');
    const leaves = flow.nodes.filter((n) => n.layer === 3 && n.parentCategoryId === CAT.dining);
    expect(leaves.map((l) => l.label).sort()).toEqual(['Coffee', 'Dining other']);
  });

  it('lets a group with no subcategories terminate rather than repeat itself', () => {
    // A single leaf echoing its parent's name and value reads as a duplicate,
    // not a breakdown. The last layer is ragged by design.
    const flow = build(basic(), 'both');
    const leaves = flow.nodes.filter((n) => n.layer === 3 && n.parentCategoryId === CAT.groceries);
    expect(leaves).toHaveLength(0);
    expect(flow.nodes.find((n) => n.categoryId === CAT.groceries && n.layer === 2)?.valueMinor).toBe(
      100000,
    );
  });

  it('never lets leaves exceed their group, even when the parent is refunded', () => {
    // Two $50 leaves under a group the parent's own $30 refund pulls down to
    // $70. Flooring each leaf alone would put $100 of leaves under a $70 group
    // and break conservation, so the second leaf is capped at the remainder.
    const cats: Category[] = [
      ...standardCategories(),
      makeCategory({ id: 'cat-fastfood', name: 'Fast Food', parentId: CAT.dining, kind: 'expense' }),
    ];
    const flow = buildCashFlow(
      [
        makeTransaction({ postedDate: '2026-03-01', amountMinor: 500000, categoryId: CAT.income }),
        makeTransaction({ postedDate: '2026-03-05', amountMinor: -5000, categoryId: 'cat-fastfood' }),
        makeTransaction({ postedDate: '2026-03-06', amountMinor: -5000, categoryId: CAT.coffee }),
        makeTransaction({ postedDate: '2026-03-07', amountMinor: 3000, categoryId: CAT.dining }),
      ],
      RANGE,
      // The legibility floors are off here: this test is about conservation,
      // and at these amounts the whole group would otherwise fold into "Other".
      { categories: cats, mode: 'both', minShare: 0, minLeafShare: 0 },
    );
    const dining = flow.nodes.find((n) => n.categoryId === CAT.dining && n.layer === 2)!;
    const leaves = flow.nodes.filter((n) => n.layer === 3 && n.parentCategoryId === CAT.dining);
    expect(dining.valueMinor).toBe(7000);
    expect(leaves).toHaveLength(2);
    expect(leaves.reduce((s, l) => s + l.valueMinor, 0)).toBe(dining.valueMinor);
    // Equal values, so the declared order breaks the tie: Coffee is filled
    // first and Fast Food takes what is left.
    expect(flow.warnings).toContainEqual({ code: 'leaf-truncated', categoryId: 'cat-fastfood' });
    expectBalanced(flow);
  });

  it('folds a leaf too thin to label back into its group', () => {
    // Coffee is 0.4% of the total — about two pixels tall at any sane chart
    // height, so it is not drawn as its own band. The group keeps the money.
    const cats: Category[] = [
      ...standardCategories(),
      makeCategory({ id: 'cat-fastfood', name: 'Fast Food', parentId: CAT.dining, kind: 'expense' }),
    ];
    const flow = buildCashFlow(
      [
        makeTransaction({ postedDate: '2026-03-01', amountMinor: 500000, categoryId: CAT.income }),
        makeTransaction({ postedDate: '2026-03-05', amountMinor: -20000, categoryId: 'cat-fastfood' }),
        makeTransaction({ postedDate: '2026-03-06', amountMinor: -2000, categoryId: CAT.coffee }),
      ],
      RANGE,
      { categories: cats, mode: 'both' },
    );
    const dining = flow.nodes.find((n) => n.categoryId === CAT.dining && n.layer === 2)!;
    expect(dining.valueMinor).toBe(22000);
    expect(flow.nodes.some((n) => n.categoryId === CAT.coffee && n.layer === 3)).toBe(false);
    // Fast Food plus a "Dining other" band carrying the folded Coffee.
    const leaves = flow.nodes.filter((n) => n.layer === 3 && n.parentCategoryId === CAT.dining);
    expect(leaves.map((l) => l.valueMinor)).toEqual([20000, 2000]);
    expectBalanced(flow);
  });

  it('leaves a group whose breakdown would be a single band unsplit', () => {
    // One leaf under a group is that group's own value said twice. It costs a
    // whole column to add nothing, so the group terminates at layer 2.
    const flow = buildCashFlow(
      [
        makeTransaction({ postedDate: '2026-03-01', amountMinor: 500000, categoryId: CAT.income }),
        makeTransaction({ postedDate: '2026-03-05', amountMinor: -20000, categoryId: CAT.coffee }),
      ],
      RANGE,
      { categories: standardCategories(), mode: 'both' },
    );
    expect(flow.nodes.filter((n) => n.layer === 3)).toHaveLength(0);
    expect(flow.warnings).toContainEqual({ code: 'group-not-split', categoryId: CAT.dining });
    expectBalanced(flow);
  });
});

describe('colour slots', () => {
  it('assigns slots in stacking order, never by value', () => {
    // Load-bearing: the eight hues only clear the colour-vision gate for
    // palette-ADJACENT pairs, so slot order MUST equal top-to-bottom order.
    const flow = build(basic(), 'groups');
    const groups = flow.nodes.filter((n) => n.layer === 2 && n.colorSlot !== null);
    const slots = groups.sort((a, b) => a.order - b.order).map((n) => n.colorSlot!);
    expect(slots).toEqual([...slots].sort((a, b) => a - b));
    expect(new Set(slots).size).toBe(slots.length);
  });

  it('leaves the hub, Other and the balancing nodes unslotted', () => {
    const flow = build(basic());
    expect(flow.nodes.find((n) => n.id === HUB_ID)!.colorSlot).toBeNull();
    expect(flow.nodes.find((n) => n.id === NET_SINK_ID)!.colorSlot).toBeNull();
  });

  it('gives a leaf the same slot as its group', () => {
    const flow = build(basic(), 'both');
    const dining = flow.nodes.find((n) => n.categoryId === CAT.dining && n.layer === 2)!;
    const leaves = flow.nodes.filter((n) => n.layer === 3 && n.parentCategoryId === CAT.dining);
    for (const leaf of leaves) expect(leaf.colorSlot).toBe(dining.colorSlot);
  });

  it('folds past the slot cap into Other without changing the total', () => {
    const cats: Category[] = [...standardCategories()];
    const txns: Transaction[] = [
      makeTransaction({ postedDate: '2026-03-01', amountMinor: 5000000, categoryId: CAT.income }),
    ];
    for (let i = 0; i < 12; i++) {
      const id = `cat-extra-${i}`;
      cats.push(makeCategory({ id, name: `Extra ${i}`, kind: 'expense', sortOrder: 100 + i }));
      txns.push(
        makeTransaction({ postedDate: '2026-03-05', amountMinor: -(120000 - i * 1000), categoryId: id }),
      );
    }
    const flow = buildCashFlow(txns, RANGE, { categories: cats, mode: 'groups' });
    const slotted = flow.nodes.filter((n) => n.layer === 2 && n.colorSlot !== null);
    expect(slotted).toHaveLength(8);
    expect(flow.nodes.find((n) => n.id === OTHER_GROUP_ID)).toBeDefined();
    expect(flow.warnings.some((w) => w.code === 'groups-folded')).toBe(true);
    expectBalanced(flow);
  });

  it('folds a sub-half-percent category rather than drawing a hairline', () => {
    const cats = [...standardCategories(), makeCategory({ id: 'cat-tiny', name: 'Tiny', kind: 'expense' })];
    const flow = buildCashFlow(
      [
        makeTransaction({ postedDate: '2026-03-01', amountMinor: 1000000, categoryId: CAT.income }),
        makeTransaction({ postedDate: '2026-03-05', amountMinor: -990000, categoryId: CAT.groceries }),
        makeTransaction({ postedDate: '2026-03-06', amountMinor: -100, categoryId: 'cat-tiny' }),
      ],
      RANGE,
      { categories: cats, mode: 'groups' },
    );
    expect(flow.nodes.find((n) => n.categoryId === 'cat-tiny')).toBeUndefined();
    expect(flow.nodes.find((n) => n.id === OTHER_GROUP_ID)?.valueMinor).toBe(100);
    expectBalanced(flow);
  });
});

describe('degenerate cases', () => {
  it('returns an empty flow for a period with nothing in it', () => {
    const flow = build([]);
    expect(flow.nodes).toEqual([]);
    expect(flow.links).toEqual([]);
    expect(flow.totalMinor).toBe(0);
    expect(flow.savingsRate).toBeNull();
    expect(flow.warnings).toEqual([{ code: 'empty' }]);
  });

  it('handles spending with no income at all', () => {
    const flow = build([
      makeTransaction({ postedDate: '2026-03-05', amountMinor: -50000, categoryId: CAT.groceries }),
    ]);
    // Not 0 and not -Infinity: with no income there is no rate to report.
    expect(flow.savingsRate).toBeNull();
    expect(flow.warnings.some((w) => w.code === 'no-income')).toBe(true);
    expect(flow.nodes.find((n) => n.id === DRAWDOWN_ID)?.valueMinor).toBe(50000);
  });

  it('handles income with no spending', () => {
    const flow = build([
      makeTransaction({ postedDate: '2026-03-01', amountMinor: 100000, categoryId: CAT.income }),
    ]);
    expect(flow.savingsRate).toBe(1);
    expect(flow.nodes.find((n) => n.id === NET_SINK_ID)?.valueMinor).toBe(100000);
  });

  it('handles a single category', () => {
    const flow = build([
      makeTransaction({ postedDate: '2026-03-01', amountMinor: 100000, categoryId: CAT.income }),
      makeTransaction({ postedDate: '2026-03-05', amountMinor: -100000, categoryId: CAT.groceries }),
    ]);
    expect(flow.nodes.filter((n) => n.layer === 2)).toHaveLength(1);
    expectBalanced(flow);
  });

  it('excludes rows outside the range', () => {
    const flow = build([
      makeTransaction({ postedDate: '2026-02-28', amountMinor: -99999, categoryId: CAT.groceries }),
      makeTransaction({ postedDate: '2026-04-01', amountMinor: -99999, categoryId: CAT.groceries }),
      makeTransaction({ postedDate: '2026-03-15', amountMinor: -1000, categoryId: CAT.groceries }),
    ]);
    expect(flow.expenseMinor).toBe(1000);
  });

  it('never emits a zero-value node', () => {
    const flow = build(basic());
    for (const node of flow.nodes) expect(node.valueMinor).toBeGreaterThan(0);
  });
});

describe('determinism', () => {
  it('is unaffected by input order', () => {
    // Seeded shuffle so a failure is reproducible.
    let seed = 42;
    const rand = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    const base = basic();
    const reference = build(base);

    for (let i = 0; i < 20; i++) {
      const shuffled = [...base];
      for (let j = shuffled.length - 1; j > 0; j--) {
        const k = Math.floor(rand() * (j + 1));
        [shuffled[j], shuffled[k]] = [shuffled[k]!, shuffled[j]!];
      }
      const flow = build(shuffled);
      expect(flow.nodes).toEqual(reference.nodes);
      expect(flow.links).toEqual(reference.links);
    }
  });

  it('breaks ties on id so equal values still produce a total order', () => {
    const cats = [
      ...standardCategories(),
      makeCategory({ id: 'cat-aaa', name: 'AAA', kind: 'expense', sortOrder: 5 }),
      makeCategory({ id: 'cat-bbb', name: 'BBB', kind: 'expense', sortOrder: 5 }),
    ];
    const txns = [
      makeTransaction({ postedDate: '2026-03-05', amountMinor: -1000, categoryId: 'cat-aaa' }),
      makeTransaction({ postedDate: '2026-03-05', amountMinor: -1000, categoryId: 'cat-bbb' }),
    ];
    const a = buildCashFlow(txns, RANGE, { categories: cats, mode: 'groups' });
    const b = buildCashFlow([...txns].reverse(), RANGE, { categories: cats, mode: 'groups' });
    expect(a.nodes.map((n) => n.id)).toEqual(b.nodes.map((n) => n.id));
  });
});
