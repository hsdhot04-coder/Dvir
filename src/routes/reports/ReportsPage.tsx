import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { Check, Copy, LayoutGrid, Table2 } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Card, EmptyState, SectionTitle } from '@/components/ui/misc';
import { SankeyChart, CashFlowTable } from '@/components/charts/SankeyChart';
import { TrendChart } from '@/components/charts/TrendChart';
import { RankedBars } from '@/components/charts/RankedBars';
import { useCategories, useSettings, useTransactionCount } from '@/hooks/useAppData';
import * as txnRepo from '@/db/repositories/transactions';
import { buildCashFlow, type SankeyMode } from '@/domain/analytics/cashflow';
import { categoryBreakdown, monthlyTrend, topMerchants } from '@/domain/analytics/summary';
import { formatRange, monthsInRange, RANGE_PRESETS, type RangePreset } from '@/domain/range';
import { monthKeyOf } from '@/domain/dates';
import { formatMoney } from '@/domain/money';
import { useUiStore } from '@/stores/uiStore';
import { cn } from '@/lib/cn';
import { IncomeSplitPrompt } from './IncomeSplitPrompt';

const MODES: Array<{ id: SankeyMode; label: string }> = [
  { id: 'categories', label: 'Categories' },
  { id: 'groups', label: 'Groups' },
  { id: 'both', label: 'Both' },
];

export default function ReportsPage() {
  const navigate = useNavigate();
  const range = useUiStore((s) => s.reportRange);
  const preset = useUiStore((s) => s.reportPreset);
  const setPreset = useUiStore((s) => s.setReportPreset);
  const setRange = useUiStore((s) => s.setReportRange);
  const refreshRange = useUiStore((s) => s.refreshReportRange);
  const mode = useUiStore((s) => s.reportSankeyMode);
  const setMode = useUiStore((s) => s.setReportSankeyMode);
  const setFilterCategoryIds = useUiStore((s) => s.setFilterCategoryIds);
  const toast = useUiStore((s) => s.toast);

  const [showRanges, setShowRanges] = useState(false);
  const [view, setView] = useState<'diagram' | 'table'>('diagram');
  const [isNarrow, setIsNarrow] = useState(
    () => typeof window !== 'undefined' && window.innerWidth < 640,
  );

  const categories = useCategories();
  const settings = useSettings();
  const txnCount = useTransactionCount();
  const currency = settings?.currency ?? 'USD';

  // A preset-derived range goes stale if the app is left open past midnight.
  useEffect(() => {
    refreshRange();
  }, [refreshRange]);

  useEffect(() => {
    const onResize = () => setIsNarrow(window.innerWidth < 640);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const transactions = useLiveQuery(
    () => txnRepo.listBetween(range.from, range.to),
    [range.from, range.to],
    undefined,
  );

  const analysis = useMemo(() => {
    if (!transactions || !categories) return null;
    const opts = { categories };
    const months = monthsInRange(range);
    const lastMonth = months.at(-1) ?? monthKeyOf(range.to);
    return {
      flow: buildCashFlow(transactions, range, { categories, mode }),
      trend: monthlyTrend(transactions, months, opts),
      breakdown: categoryBreakdown(transactions, lastMonth, opts),
      merchants: topMerchants(transactions, { ...opts, limit: 8 }),
      months,
    };
  }, [transactions, categories, range, mode]);

  async function copySummary() {
    if (!analysis) return;
    const f = analysis.flow;
    const money = (v: number) => formatMoney(v, { currency, signDisplay: 'never' });
    const lines = [
      `Cash flow — ${formatRange(range)}`,
      `Income: ${money(f.incomeMinor)}`,
      `Expenses: ${money(f.expenseMinor)}`,
      `Net: ${formatMoney(f.netMinor, { currency })}`,
      f.savingsRate === null ? 'Savings rate: —' : `Savings rate: ${(f.savingsRate * 100).toFixed(1)}%`,
      '',
      ...f.nodes
        .filter((n) => n.layer === 2)
        .map((n) => `  ${n.label}: ${money(n.valueMinor)} (${(n.share * 100).toFixed(1)}%)`),
    ];
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      toast('Summary copied', 'success');
    } catch {
      toast('Could not reach the clipboard', 'error');
    }
  }

  if (txnCount === 0) {
    return (
      <EmptyState
        title="Nothing to report yet"
        body="Once you have some transactions, this page shows where your money came from and where it went."
        action={<Button onClick={() => navigate('/import')}>Import a file</Button>}
      />
    );
  }

  const showTable = isNarrow || view === 'table';

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-semibold">Reports</h1>
        <Button variant="secondary" size="sm" onClick={() => setShowRanges((v) => !v)}>
          {formatRange(range)}
        </Button>
      </header>

      {showRanges && (
        <Card className="p-0">
          <ul className="divide-y divide-[var(--color-line)]">
            {RANGE_PRESETS.filter((p) => p.id !== 'custom').map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  className="flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left text-sm hover:bg-[var(--color-surface-2)]"
                  onClick={() => {
                    setPreset(p.id as RangePreset);
                    setShowRanges(false);
                  }}
                >
                  {p.label}
                  {preset === p.id && <Check size={16} className="text-[var(--color-brand-ink)]" aria-hidden />}
                </button>
              </li>
            ))}
            <li className="flex flex-wrap items-end gap-2 border-t border-[var(--color-line)] px-4 py-3">
              <label className="flex flex-col gap-1 text-xs text-[var(--color-ink-2)]">
                From
                <input
                  type="date"
                  value={range.from}
                  onChange={(e) => e.target.value && setRange({ ...range, from: e.target.value })}
                  className="min-h-[38px] rounded-lg border border-[var(--color-line)] bg-[var(--color-surface)] px-2 text-[16px]"
                />
              </label>
              <label className="flex flex-col gap-1 text-xs text-[var(--color-ink-2)]">
                To
                <input
                  type="date"
                  value={range.to}
                  onChange={(e) => e.target.value && setRange({ ...range, to: e.target.value })}
                  className="min-h-[38px] rounded-lg border border-[var(--color-line)] bg-[var(--color-surface)] px-2 text-[16px]"
                />
              </label>
            </li>
          </ul>
        </Card>
      )}

      <IncomeSplitPrompt />

      {!analysis ? (
        <p className="py-10 text-center text-sm text-[var(--color-ink-3)]">Loading…</p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
            <StatTile
              label="Total income"
              value={formatMoney(analysis.flow.incomeMinor, { currency, signDisplay: 'never' })}
              tone="good"
            />
            <StatTile
              label="Total expenses"
              value={formatMoney(analysis.flow.expenseMinor, { currency, signDisplay: 'never' })}
            />
            <StatTile
              label="Net income"
              value={formatMoney(analysis.flow.netMinor, { currency })}
              // Colour alone never carries the meaning — the glyph and word do.
              glyph={analysis.flow.netMinor >= 0 ? '▲' : '▼'}
              tone={analysis.flow.netMinor >= 0 ? 'good' : 'bad'}
            />
            <StatTile
              label="Savings rate"
              value={
                analysis.flow.savingsRate === null
                  ? '—'
                  : `${(analysis.flow.savingsRate * 100).toFixed(1)}%`
              }
              hint={analysis.flow.savingsRate === null ? 'No income this period' : undefined}
            />
          </div>

          <section>
            <SectionTitle
              action={
                <div className="flex items-center gap-2">
                  <Button size="sm" variant="ghost" onClick={() => void copySummary()}>
                    <Copy size={13} aria-hidden /> Copy
                  </Button>
                  {!isNarrow && (
                    <button
                      type="button"
                      onClick={() => setView((v) => (v === 'diagram' ? 'table' : 'diagram'))}
                      className="flex items-center gap-1 text-xs font-medium text-[var(--color-brand-ink)]"
                    >
                      {view === 'diagram' ? <Table2 size={13} aria-hidden /> : <LayoutGrid size={13} aria-hidden />}
                      {view === 'diagram' ? 'Table' : 'Diagram'}
                    </button>
                  )}
                </div>
              }
            >
              Cash flow
            </SectionTitle>

            <div className="mb-2 flex gap-1 rounded-xl bg-[var(--color-surface-3)] p-1">
              {MODES.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setMode(m.id)}
                  aria-pressed={mode === m.id}
                  className={cn(
                    'flex-1 rounded-lg py-1.5 text-xs font-medium transition-colors',
                    mode === m.id
                      ? 'bg-[var(--color-surface)] text-[var(--color-ink)] shadow-sm'
                      : 'text-[var(--color-ink-2)]',
                  )}
                >
                  {m.label}
                </button>
              ))}
            </div>

            <Card>
              {showTable ? (
                <>
                  <CashFlowTable flow={analysis.flow} currency={currency} />
                  {isNarrow && (
                    <p className="mt-3 text-xs text-[var(--color-ink-3)]">
                      The diagram needs a wider screen to label its bands legibly, so this table is
                      the view on a phone. Rotate or open on a larger screen to see the flow chart.
                    </p>
                  )}
                </>
              ) : (
                <SankeyChart
                  flow={analysis.flow}
                  currency={currency}
                  onSelectNode={(node) => {
                    if (!node.categoryId) return;
                    setFilterCategoryIds([node.categoryId]);
                    navigate('/transactions');
                  }}
                />
              )}
            </Card>
          </section>

          {analysis.months.length > 1 && (
            <section>
              <SectionTitle>Month by month</SectionTitle>
              <Card>
                <TrendChart points={analysis.trend} currency={currency} showIncome />
              </Card>
            </section>
          )}

          <section>
            <SectionTitle>Top merchants</SectionTitle>
            <Card>
              <RankedBars
                currency={currency}
                emptyLabel="No spending in this period."
                maxRows={8}
                data={analysis.merchants.map((m) => ({
                  id: m.merchantKey,
                  label: m.merchantName,
                  valueMinor: m.totalMinor,
                  share:
                    analysis.flow.expenseMinor === 0 ? 0 : m.totalMinor / analysis.flow.expenseMinor,
                  count: m.count,
                }))}
              />
            </Card>
          </section>
        </>
      )}
    </div>
  );
}

function StatTile({
  label,
  value,
  tone,
  glyph,
  hint,
}: {
  label: string;
  value: string;
  tone?: 'good' | 'bad';
  glyph?: string;
  hint?: string;
}) {
  return (
    <div className="rounded-2xl border border-[var(--color-line)] bg-[var(--color-surface)] px-3 py-2.5">
      <p className="text-[11px] uppercase tracking-wide text-[var(--color-ink-3)]">{label}</p>
      <p
        className={cn(
          'mt-0.5 truncate text-lg font-semibold',
          tone === 'bad' && 'text-[var(--color-spend)]',
          tone === 'good' && 'text-[var(--color-income)]',
        )}
      >
        {glyph && (
          <span aria-hidden className="mr-1 text-sm">
            {glyph}
          </span>
        )}
        {value}
      </p>
      {hint && <p className="text-[11px] text-[var(--color-ink-3)]">{hint}</p>}
    </div>
  );
}
