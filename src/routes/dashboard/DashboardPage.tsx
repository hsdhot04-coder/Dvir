import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { ChevronLeft, ChevronRight, TrendingDown, TrendingUp } from 'lucide-react';
import { useCategories, useSettings, useTransactionCount } from '@/hooks/useAppData';
import * as txnRepo from '@/db/repositories/transactions';
import {
  categoryBreakdown,
  compareMonths,
  monthlyTrend,
  topMerchants,
} from '@/domain/analytics/summary';
import { addMonthKey, formatMonthKey, lastNMonths, monthKeyToday } from '@/domain/dates';
import { formatMoney } from '@/domain/money';
import { RankedBars } from '@/components/charts/RankedBars';
import { TrendChart } from '@/components/charts/TrendChart';
import { Card, EmptyState, SectionTitle } from '@/components/ui/misc';
import { Button } from '@/components/ui/Button';
import { useUiStore } from '@/stores/uiStore';
import { cn } from '@/lib/cn';

const TREND_MONTHS = 6;

export default function DashboardPage() {
  const navigate = useNavigate();
  const month = useUiStore((s) => s.month);
  const setMonth = useUiStore((s) => s.setMonth);
  const setFilterCategoryIds = useUiStore((s) => s.setFilterCategoryIds);
  const setQuickAddOpen = useUiStore((s) => s.setQuickAddOpen);

  const [showIncome, setShowIncome] = useState(true);

  const categories = useCategories();
  const settings = useSettings();
  const txnCount = useTransactionCount();
  const currency = settings?.currency ?? 'USD';

  const trendMonths = useMemo(() => lastNMonths(month, TREND_MONTHS), [month]);

  // One read covering the trend window and the compared month, then all the
  // maths happens in pure functions over that array.
  const transactions = useLiveQuery(
    () => txnRepo.listSince(`${addMonthKey(month, -(TREND_MONTHS + 1))}-01`),
    [month],
    undefined,
  );

  const analytics = useMemo(() => {
    if (!transactions || !categories) return null;
    const opts = { categories };
    const previous = addMonthKey(month, -1);
    return {
      comparison: compareMonths(transactions, month, previous, opts),
      breakdown: categoryBreakdown(transactions, month, opts, previous),
      trend: monthlyTrend(transactions, trendMonths, opts),
      merchants: topMerchants(transactions, { ...opts, month, limit: 5 }),
    };
  }, [transactions, categories, month, trendMonths]);

  const isCurrentMonth = month === monthKeyToday();

  if (txnCount === 0) {
    return (
      <EmptyState
        title="Nothing tracked yet"
        body="Log what you spent today, or import a statement from your bank to fill in the last few months at once."
        action={
          <div className="flex gap-2">
            <Button onClick={() => setQuickAddOpen(true)}>Add an expense</Button>
            <Button variant="secondary" onClick={() => navigate('/import')}>
              Import a file
            </Button>
          </div>
        }
      />
    );
  }

  return (
    <div className="flex flex-col gap-5">
      {/* Month selector */}
      <header className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setMonth(addMonthKey(month, -1))}
          aria-label="Previous month"
          className="rounded-lg p-2 text-[var(--color-ink-2)] hover:bg-[var(--color-surface-3)]"
        >
          <ChevronLeft size={20} aria-hidden />
        </button>
        <h1 className="text-lg font-semibold">{formatMonthKey(month)}</h1>
        <button
          type="button"
          onClick={() => setMonth(addMonthKey(month, 1))}
          disabled={isCurrentMonth}
          aria-label="Next month"
          className="rounded-lg p-2 text-[var(--color-ink-2)] hover:bg-[var(--color-surface-3)] disabled:opacity-30"
        >
          <ChevronRight size={20} aria-hidden />
        </button>
      </header>

      {!analytics ? (
        <p className="py-10 text-center text-sm text-[var(--color-ink-3)]">Loading…</p>
      ) : (
        <>
          {/* Headline figure. Proportional figures, not tabular — it stands alone. */}
          <Card className="text-center">
            <p className="text-sm text-[var(--color-ink-2)]">Spent this month</p>
            <p className="my-1 text-4xl font-semibold">
              {formatMoney(analytics.comparison.current.spentMinor, {
                currency,
                signDisplay: 'never',
              })}
            </p>
            <DeltaLine
              deltaMinor={analytics.comparison.spentDeltaMinor}
              ratio={analytics.comparison.spentDeltaRatio}
              currency={currency}
            />
          </Card>

          <div className="grid grid-cols-3 gap-2">
            <StatTile
              label="Income"
              value={formatMoney(analytics.comparison.current.incomeMinor, {
                currency,
                signDisplay: 'never',
              })}
            />
            <StatTile
              label="Net"
              value={formatMoney(analytics.comparison.current.netMinor, { currency })}
              tone={analytics.comparison.current.netMinor < 0 ? 'bad' : 'good'}
            />
            <StatTile label="Count" value={String(analytics.comparison.current.transactionCount)} />
          </div>

          <section>
            <SectionTitle
              action={
                <button
                  type="button"
                  onClick={() => setShowIncome((v) => !v)}
                  className="text-xs font-medium text-[var(--color-brand-ink)]"
                >
                  {showIncome ? 'Spending only' : 'Show income'}
                </button>
              }
            >
              Last {TREND_MONTHS} months
            </SectionTitle>
            <Card>
              <TrendChart
                points={analytics.trend}
                currency={currency}
                showIncome={showIncome}
                selectedMonth={month}
                onSelectMonth={setMonth}
              />
            </Card>
          </section>

          <section>
            <SectionTitle>Where it went</SectionTitle>
            <Card>
              <RankedBars
                currency={currency}
                emptyLabel="No spending recorded this month."
                data={analytics.breakdown.map((row) => ({
                  id: row.categoryId,
                  label: row.name,
                  valueMinor: row.spentMinor,
                  share: row.share,
                  deltaMinor: row.deltaMinor,
                  dotColor: row.color,
                }))}
                onSelect={(categoryId) => {
                  setFilterCategoryIds([categoryId]);
                  navigate('/transactions');
                }}
              />
            </Card>
          </section>

          {analytics.merchants.length > 0 && (
            <section>
              <SectionTitle>Top merchants</SectionTitle>
              <Card className="p-0">
                <table className="w-full text-sm">
                  <caption className="sr-only">
                    Merchants ranked by total spend in {formatMonthKey(month)}
                  </caption>
                  <thead>
                    <tr className="border-b border-[var(--color-line)] text-left text-xs text-[var(--chart-muted)]">
                      <th scope="col" className="px-4 py-2 font-medium">
                        Merchant
                      </th>
                      <th scope="col" className="px-2 py-2 text-right font-medium">
                        Times
                      </th>
                      <th scope="col" className="px-4 py-2 text-right font-medium">
                        Total
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--color-line)]">
                    {analytics.merchants.map((m) => (
                      <tr key={m.merchantKey}>
                        <td className="max-w-0 truncate px-4 py-2.5">{m.merchantName}</td>
                        <td className="px-2 py-2.5 text-right tnum text-[var(--color-ink-2)]">
                          {m.count}
                        </td>
                        <td className="px-4 py-2.5 text-right font-medium tnum">
                          {formatMoney(m.totalMinor, { currency, signDisplay: 'never' })}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Card>
            </section>
          )}
        </>
      )}
    </div>
  );
}

function StatTile({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone?: 'good' | 'bad';
}) {
  return (
    <div className="rounded-2xl border border-[var(--color-line)] bg-[var(--color-surface)] px-3 py-2.5 text-center">
      <p className="text-[11px] uppercase tracking-wide text-[var(--color-ink-3)]">{label}</p>
      <p
        className={cn(
          'mt-0.5 truncate text-base font-semibold',
          tone === 'bad' && 'text-[var(--color-spend)]',
          tone === 'good' && 'text-[var(--color-income)]',
        )}
      >
        {value}
      </p>
    </div>
  );
}

function DeltaLine({
  deltaMinor,
  ratio,
  currency,
}: {
  deltaMinor: number;
  ratio: number | null;
  currency: string;
}) {
  if (deltaMinor === 0) {
    return <p className="text-sm text-[var(--color-ink-3)]">Same as last month</p>;
  }
  const up = deltaMinor > 0;
  const Icon = up ? TrendingUp : TrendingDown;
  return (
    <p
      className={cn(
        'flex items-center justify-center gap-1.5 text-sm',
        up ? 'text-[var(--color-spend)]' : 'text-[var(--color-income)]',
      )}
    >
      <Icon size={15} aria-hidden />
      {formatMoney(Math.abs(deltaMinor), { currency, signDisplay: 'never' })}
      {ratio !== null && ` (${Math.abs(Math.round(ratio * 100))}%)`} {up ? 'more' : 'less'} than last
      month
    </p>
  );
}
