import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { CalendarClock, RefreshCw, TrendingUp } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Badge, Card, EmptyState, SectionTitle } from '@/components/ui/misc';
import { useSettings, useTransactionCount } from '@/hooks/useAppData';
import * as recurringService from '@/services/recurring';
import { cadenceLabel } from '@/domain/recurring/cadence';
import { formatDaysUntil, formatIsoDate } from '@/domain/dates';
import { formatMoney } from '@/domain/money';
import type { RecurringSeries } from '@/domain/types';
import { useUiStore } from '@/stores/uiStore';
import { cn } from '@/lib/cn';

type Tab = 'subscriptions' | 'bills' | 'income' | 'dismissed';

export default function RecurringPage() {
  const [tab, setTab] = useState<Tab>('subscriptions');
  const [scanning, setScanning] = useState(false);
  const toast = useUiStore((s) => s.toast);
  const settings = useSettings();
  const txnCount = useTransactionCount();
  const currency = settings?.currency ?? 'USD';

  const series = useLiveQuery(() => recurringService.list(), [], undefined);
  const summary = useMemo(
    () => (series ? recurringService.summarize(series) : null),
    [series],
  );

  async function rescan() {
    setScanning(true);
    try {
      const found = await recurringService.rescan();
      toast(`Found ${found.length} recurring charge${found.length === 1 ? '' : 's'}`, 'success');
    } finally {
      setScanning(false);
    }
  }

  const lists: Record<Tab, RecurringSeries[]> = {
    subscriptions: summary?.subscriptions ?? [],
    bills: summary?.bills ?? [],
    income: summary?.income ?? [],
    dismissed: summary?.rejected ?? [],
  };

  const tabs: Array<{ id: Tab; label: string }> = [
    { id: 'subscriptions', label: `Subscriptions (${lists.subscriptions.length})` },
    { id: 'bills', label: `Bills (${lists.bills.length})` },
    { id: 'income', label: `Income (${lists.income.length})` },
    { id: 'dismissed', label: `Dismissed (${lists.dismissed.length})` },
  ];

  if (txnCount === 0) {
    return (
      <EmptyState
        title="Nothing to scan yet"
        body="Once you have a few months of transactions, this page finds the charges that repeat."
      />
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <header className="flex items-center justify-between gap-2">
        <h1 className="text-xl font-semibold">Recurring</h1>
        <Button variant="secondary" size="sm" disabled={scanning} onClick={() => void rescan()}>
          <RefreshCw size={14} aria-hidden className={cn(scanning && 'animate-spin')} />
          {scanning ? 'Scanning…' : 'Scan'}
        </Button>
      </header>

      {summary && summary.subscriptions.length > 0 && (
        <Card className="text-center">
          <p className="text-sm text-[var(--color-ink-2)]">Subscriptions cost you about</p>
          <p className="my-1 text-3xl font-semibold">
            {formatMoney(summary.subscriptionMonthlyMinor, { currency, signDisplay: 'never' })}
            <span className="text-lg font-normal text-[var(--color-ink-3)]"> / month</span>
          </p>
          <p className="text-xs text-[var(--color-ink-3)]">
            Annual and quarterly charges are spread across the year.
          </p>
        </Card>
      )}

      {summary && summary.upcoming.length > 0 && (
        <section>
          <SectionTitle>Coming up</SectionTitle>
          <Card className="p-0">
            <ul className="divide-y divide-[var(--color-line)]">
              {summary.upcoming.map((s) => (
                <li key={s.id} className="flex items-center gap-3 px-4 py-2.5">
                  <CalendarClock size={16} className="shrink-0 text-[var(--color-ink-3)]" aria-hidden />
                  <div className="min-w-0 grow">
                    <p className="truncate text-sm font-medium">{s.displayName}</p>
                    <p className="text-xs text-[var(--color-ink-3)]">
                      {formatDaysUntil(s.nextExpectedDate!)} · {formatIsoDate(s.nextExpectedDate!)}
                    </p>
                  </div>
                  <span className="shrink-0 text-sm tnum">
                    {formatMoney(s.typicalAmountMinor, { currency })}
                  </span>
                </li>
              ))}
            </ul>
          </Card>
        </section>
      )}

      <div className="flex gap-1 overflow-x-auto rounded-xl bg-[var(--color-surface-3)] p-1 no-scrollbar">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            aria-pressed={tab === t.id}
            className={cn(
              'shrink-0 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors',
              tab === t.id
                ? 'bg-[var(--color-surface)] text-[var(--color-ink)] shadow-sm'
                : 'text-[var(--color-ink-2)]',
            )}
          >
            {t.label}
          </button>
        ))}
      </div>

      {series === undefined ? (
        <p className="py-10 text-center text-sm text-[var(--color-ink-3)]">Loading…</p>
      ) : lists[tab].length === 0 ? (
        <EmptyState
          title={series.length === 0 ? 'Nothing detected yet' : 'Nothing in this tab'}
          body={
            series.length === 0
              ? 'Run a scan to look for charges that repeat on a schedule.'
              : undefined
          }
          action={
            series.length === 0 ? (
              <Button onClick={() => void rescan()}>Scan for recurring charges</Button>
            ) : undefined
          }
        />
      ) : (
        <ul className="flex flex-col gap-2">
          {lists[tab].map((s) => (
            <SeriesCard key={s.id} series={s} currency={currency} />
          ))}
        </ul>
      )}

      <p className="px-1 text-xs text-[var(--color-ink-3)]">
        Detection is a best guess from your transaction history — it can miss an irregular
        subscription or occasionally invent one from a coincidence. This app can surface what you are
        paying for, but it cannot cancel anything on your behalf.
      </p>
    </div>
  );
}

function SeriesCard({ series: s, currency }: { series: RecurringSeries; currency: string }) {
  const toast = useUiStore((s2) => s2.toast);
  const setSearch = useUiStore((s2) => s2.setSearch);
  const latestChange = s.priceChanges?.[s.priceChanges.length - 1];

  return (
    <li>
      <Card>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="truncate font-medium">{s.displayName}</p>
            <p className="text-xs text-[var(--color-ink-3)]">
              {cadenceLabel(s.cadence)} · seen {s.occurrenceCount}×
              {s.missedPeriods > 0 && ` · ${s.missedPeriods} skipped`}
              {s.status === 'lapsed' && ' · may have stopped'}
              {s.status === 'ended' && ' · ended'}
            </p>
          </div>
          <div className="shrink-0 text-right">
            <p className="tnum font-medium">{formatMoney(s.typicalAmountMinor, { currency })}</p>
            {s.variableAmount && (
              <p className="text-xs text-[var(--color-ink-3)]">
                {formatMoney(s.amountMaxMinor, { currency, signDisplay: 'never' })}–
                {formatMoney(s.amountMinMinor, { currency, signDisplay: 'never' })}
              </p>
            )}
          </div>
        </div>

        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          {s.nextExpectedDate && (
            <Badge tone="brand">Next {formatDaysUntil(s.nextExpectedDate)}</Badge>
          )}
          {s.confidence < 0.5 && <Badge tone="warn">Possible — not certain</Badge>}
          {s.userState === 'confirmed' && <Badge tone="good">Confirmed</Badge>}
          {s.variableAmount && <Badge tone="neutral">Amount varies</Badge>}
        </div>

        {latestChange && (
          <p className="mt-2 flex items-center gap-1.5 rounded-lg bg-[var(--color-warn)]/10 px-2.5 py-1.5 text-xs">
            <TrendingUp size={13} className="shrink-0 text-[var(--color-warn)]" aria-hidden />
            Went from {formatMoney(latestChange.fromMinor, { currency, signDisplay: 'never' })} to{' '}
            {formatMoney(latestChange.toMinor, { currency, signDisplay: 'never' })} on{' '}
            {formatIsoDate(latestChange.at)}
          </p>
        )}

        <div className="mt-2 flex flex-wrap gap-1 border-t border-[var(--color-line)] pt-2">
          <Button size="sm" variant="ghost" onClick={() => setSearch(s.displayName)}>
            View charges
          </Button>
          {s.userState !== 'confirmed' && (
            <Button
              size="sm"
              variant="ghost"
              onClick={async () => {
                await recurringService.setUserState(s.id, 'confirmed');
                toast('Confirmed', 'success');
              }}
            >
              This is right
            </Button>
          )}
          {s.userState !== 'rejected' ? (
            <Button
              size="sm"
              variant="ghost"
              onClick={async () => {
                await recurringService.setUserState(s.id, 'rejected');
                toast('Dismissed — it will not come back on the next scan', 'info');
              }}
            >
              Not recurring
            </Button>
          ) : (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => void recurringService.setUserState(s.id, 'unreviewed')}
            >
              Restore
            </Button>
          )}
          <Button
            size="sm"
            variant="ghost"
            onClick={() => void recurringService.update(s.id, { isSubscription: !s.isSubscription })}
          >
            {s.isSubscription ? 'Treat as a bill' : 'Treat as a subscription'}
          </Button>
        </div>
      </Card>
    </li>
  );
}
