import { describe, it, expect, beforeEach } from 'vitest';
import { layoutSankey, countCrossings, layerHeight, DEFAULT_GEOMETRY } from './sankey';
import { buildCashFlow, type CashFlow, type SankeyMode } from './cashflow';
import { monthRange } from './summary';
import { CAT, makeCategory, makeTransaction, resetFactories, standardCategories } from '@/test/factories';
import type { Category, Transaction } from '@/domain/types';

const RANGE = monthRange('2026-03');
const categories = standardCategories();

beforeEach(resetFactories);

function flowOf(txns: Transaction[], mode: SankeyMode = 'both', cats: Category[] = categories): CashFlow {
  return buildCashFlow(txns, RANGE, { categories: cats, mode });
}

const basic = () => [
  makeTransaction({ postedDate: '2026-03-01', amountMinor: 500000, categoryId: CAT.income }),
  makeTransaction({ postedDate: '2026-03-05', amountMinor: -100000, categoryId: CAT.groceries }),
  makeTransaction({ postedDate: '2026-03-08', amountMinor: -60000, categoryId: CAT.dining }),
  makeTransaction({ postedDate: '2026-03-09', amountMinor: -40000, categoryId: CAT.coffee }),
];

describe('proportionality', () => {
  it('makes every band height exactly proportional to its value', () => {
    // This is the test that forbids a minimum-band-height clamp from ever being
    // reintroduced. A clamp makes small bands read larger than they are, and
    // the heights stop summing to the plot — a lie the chart cannot signal.
    const layout = layoutSankey(flowOf(basic()));
    const flow = flowOf(basic());
    for (const node of layout.nodes) {
      const source = flow.nodes.find((n) => n.id === node.id)!;
      expect(node.h / layout.scale).toBeCloseTo(source.valueMinor, 6);
    }
  });

  it('gives layers 0, 1 and 2 identical total band height', () => {
    const layout = layoutSankey(flowOf(basic()));
    expect(layerHeight(layout, 0)).toBeCloseTo(layerHeight(layout, 1), 6);
    expect(layerHeight(layout, 1)).toBeCloseTo(layerHeight(layout, 2), 6);
  });

  it('uses one scale for every layer, so layers stay comparable', () => {
    // A per-layer scale would let a 2-band layer inflate against a 5-band one.
    const layout = layoutSankey(flowOf(basic()));
    const scales = new Set(
      layout.nodes.map((n) => Math.round((n.h / n.valueMinor) * 1e9) / 1e9),
    );
    expect(scales.size).toBe(1);
  });

  it('fits inside the plot area', () => {
    const layout = layoutSankey(flowOf(basic()));
    const { padding, height, width } = DEFAULT_GEOMETRY;
    for (const node of layout.nodes) {
      expect(node.y).toBeGreaterThanOrEqual(padding.top - 0.01);
      expect(node.y + node.h).toBeLessThanOrEqual(height - padding.bottom + 0.01);
      expect(node.x).toBeGreaterThanOrEqual(padding.left - 0.01);
      expect(node.x + node.w).toBeLessThanOrEqual(width - padding.right + 0.01);
    }
  });
});

describe('stacking', () => {
  it('separates bands within a layer by exactly nodePad', () => {
    const layout = layoutSankey(flowOf(basic()));
    for (let layer = 0; layer < 4; layer++) {
      const inLayer = layout.nodes.filter((n) => n.layer === layer).sort((a, b) => a.order - b.order);
      for (let i = 0; i + 1 < inLayer.length; i++) {
        const a = inLayer[i]!;
        const b = inLayer[i + 1]!;
        expect(a.y + a.h + DEFAULT_GEOMETRY.nodePad).toBeCloseTo(b.y, 6);
      }
    }
  });

  it('never overlaps two bands', () => {
    const layout = layoutSankey(flowOf(basic()));
    for (let layer = 0; layer < 4; layer++) {
      const inLayer = layout.nodes.filter((n) => n.layer === layer).sort((a, b) => a.y - b.y);
      for (let i = 0; i + 1 < inLayer.length; i++) {
        expect(inLayer[i]!.y + inLayer[i]!.h).toBeLessThanOrEqual(inLayer[i + 1]!.y + 0.01);
      }
    }
  });

  it('centres each layer vertically', () => {
    const layout = layoutSankey(flowOf(basic()));
    const { padding, height } = DEFAULT_GEOMETRY;
    for (let layer = 0; layer < 3; layer++) {
      const inLayer = layout.nodes.filter((n) => n.layer === layer).sort((a, b) => a.y - b.y);
      if (inLayer.length === 0) continue;
      const top = inLayer[0]!.y;
      const bottom = inLayer.at(-1)!.y + inLayer.at(-1)!.h;
      const above = top - padding.top;
      const below = height - padding.bottom - bottom;
      expect(above).toBeCloseTo(below, 6);
    }
  });

  it('places each layer at a distinct increasing x', () => {
    const layout = layoutSankey(flowOf(basic()));
    const xByLayer = new Map<number, number>();
    for (const n of layout.nodes) xByLayer.set(n.layer, n.x);
    const xs = [...xByLayer.entries()].sort((a, b) => a[0] - b[0]).map(([, x]) => x);
    for (let i = 0; i + 1 < xs.length; i++) expect(xs[i]!).toBeLessThan(xs[i + 1]!);
  });
});

describe('ribbons', () => {
  it('meets both of its nodes within their vertical extent', () => {
    const layout = layoutSankey(flowOf(basic()));
    for (const link of layout.links) {
      if (link.path === '') continue;
      const source = layout.nodes.find((n) => n.id === link.sourceId)!;
      const target = layout.nodes.find((n) => n.id === link.targetId)!;
      expect(link.sourceY).toBeGreaterThanOrEqual(source.y - 0.01);
      expect(link.sourceY + link.thickness).toBeLessThanOrEqual(source.y + source.h + 0.01);
      expect(link.targetY).toBeGreaterThanOrEqual(target.y - 0.01);
      expect(link.targetY + link.thickness).toBeLessThanOrEqual(target.y + target.h + 0.01);
    }
  });

  it('is the same thickness at both ends', () => {
    const layout = layoutSankey(flowOf(basic()));
    for (const link of layout.links) {
      if (link.path === '') continue;
      expect(link.thickness).toBeCloseTo(link.valueMinor * layout.scale, 6);
    }
  });

  it('emits a closed path with two curves', () => {
    const layout = layoutSankey(flowOf(basic()));
    const link = layout.links.find((l) => l.path !== '')!;
    expect(link.path).toMatch(/^M/);
    expect(link.path.match(/C/g)).toHaveLength(2);
    expect(link.path.endsWith('Z')).toBe(true);
  });

  it('stacks outbound ribbons in order without gaps', () => {
    const layout = layoutSankey(flowOf(basic()));
    const hub = layout.nodes.find((n) => n.id === 'hub')!;
    const out = layout.links
      .filter((l) => l.sourceId === 'hub')
      .sort((a, b) => a.sourceOffsetMinor - b.sourceOffsetMinor);
    let cursor = hub.y;
    for (const link of out) {
      expect(link.sourceY).toBeCloseTo(cursor, 6);
      cursor = link.sourceY + link.thickness;
    }
    expect(cursor).toBeCloseTo(hub.y + hub.h, 6);
  });
});

describe('crossings', () => {
  it('produces none, because the flow graph is a tree', () => {
    expect(countCrossings(layoutSankey(flowOf(basic())))).toBe(0);
  });

  it('produces none in every mode', () => {
    for (const mode of ['groups', 'categories', 'both'] as const) {
      expect(countCrossings(layoutSankey(flowOf(basic(), mode)))).toBe(0);
    }
  });

  it('produces none with many groups', () => {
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
    expect(countCrossings(layoutSankey(flowOf(txns, 'groups', cats)))).toBe(0);
  });
});

describe('degenerate input', () => {
  it('returns an empty layout for an empty flow', () => {
    const layout = layoutSankey(flowOf([]));
    expect(layout.empty).toBe(true);
    expect(layout.nodes).toEqual([]);
    expect(layout.links).toEqual([]);
  });

  it('lets a single band fill the plot height', () => {
    const layout = layoutSankey(
      flowOf([
        makeTransaction({ postedDate: '2026-03-01', amountMinor: 100000, categoryId: CAT.income }),
        makeTransaction({ postedDate: '2026-03-05', amountMinor: -100000, categoryId: CAT.groceries }),
      ]),
    );
    const { padding, height } = DEFAULT_GEOMETRY;
    const hub = layout.nodes.find((n) => n.id === 'hub')!;
    expect(hub.h).toBeCloseTo(height - padding.top - padding.bottom, 6);
  });

  it('handles one category dwarfing all the others', () => {
    const cats = [...standardCategories(), makeCategory({ id: 'cat-small', name: 'Small', kind: 'expense' })];
    const layout = layoutSankey(
      flowOf(
        [
          makeTransaction({ postedDate: '2026-03-01', amountMinor: 1000000, categoryId: CAT.income }),
          makeTransaction({ postedDate: '2026-03-05', amountMinor: -950000, categoryId: CAT.groceries }),
          makeTransaction({ postedDate: '2026-03-06', amountMinor: -20000, categoryId: 'cat-small' }),
        ],
        'groups',
        cats,
      ),
    );
    expect(countCrossings(layout)).toBe(0);
    for (const node of layout.nodes) expect(node.h).toBeGreaterThan(0);
  });
});

describe('determinism', () => {
  it('produces identical geometry regardless of input order', () => {
    let seed = 7;
    const rand = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    const base = basic();
    const reference = layoutSankey(flowOf(base));

    for (let i = 0; i < 20; i++) {
      const shuffled = [...base];
      for (let j = shuffled.length - 1; j > 0; j--) {
        const k = Math.floor(rand() * (j + 1));
        [shuffled[j], shuffled[k]] = [shuffled[k]!, shuffled[j]!];
      }
      expect(layoutSankey(flowOf(shuffled))).toEqual(reference);
    }
  });
});
