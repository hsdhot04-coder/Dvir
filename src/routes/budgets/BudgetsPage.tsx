import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { ChevronLeft, ChevronRight, Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Sheet } from '@/components/ui/Sheet';
import { Select, TextInput } from '@/components/ui/Field';
import { Card, EmptyState, ProgressBar, SectionTitle } from '@/components/ui/misc';
import { useActiveCategories, useSettings } from '@/hooks/useAppData';
import * as budgetsRepo from '@/db/repositories/budgets';
import { loadMonthProgress, refreshAlerts } from '@/services/budgets';
import { paceMessage } from '@/domain/budget/progress';
import { addMonthKey, formatMonthKey, monthKeyToday } from '@/domain/dates';
import { formatMoney, parseMoneyToMinor } from '@/domain/money';
import { useUiStore } from '@/stores/uiStore';
import { cn } from '@/lib/cn';

export default function BudgetsPage() {
  const navigate = useNavigate();
  const month = useUiStore((s) => s.month);
  const setMonth = useUiStore((s) => s.setMonth);
  const setFilterCategoryIds = useUiStore((s) => s.setFilterCategoryIds);
  const toast = useUiStore((s) => s.toast);

  const [editorOpen, setEditorOpen] = useState(false);
  const settings = useSettings();
  const currency = settings?.currency ?? 'USD';

  const data = useLiveQuery(() => loadMonthProgress(month), [month], undefined);

  // Alert evaluation writes, so it cannot live inside the live query — Dexie
  // runs those callbacks in a read-only transaction. Raising alerts is
  // idempotent (ids are deterministic), so running it as an effect is safe.
  useEffect(() => {
    void refreshAlerts(month);
  }, [month, data?.totalSpentMinor]);

  const isCurrentMonth = month === monthKeyToday();

  return (
    <div className="flex flex-col gap-4">
      <header className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setMonth(addMonthKey(month, -1))}
          aria-label="Previous month"
          className="rounded-lg p-2 text-[var(--color-ink-2)] hover:bg-[var(--color-surface-3)]"
        >
          <ChevronLeft size={20} aria-hidden />
        </button>
        <h1 className="text-lg font-semibold">Budgets · {formatMonthKey(month)}</h1>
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

      {!data ? (
        <p className="py-10 text-center text-sm text-[var(--color-ink-3)]">Loading…</p>
      ) : data.progress.length === 0 ? (
        <EmptyState
          title="No budgets yet"
          body="Set a monthly limit for a category and this page will track how you are doing against it."
          action={<Button onClick={() => setEditorOpen(true)}>Create a budget</Button>}
        />
      ) : (
        <>
          <Card className="text-center">
            <p className="text-sm text-[var(--color-ink-2)]">Budgeted this month</p>
            <p className="my-1 text-3xl font-semibold">
              {formatMoney(data.totalSpentMinor, { currency, signDisplay: 'never' })}
              <span className="text-lg font-normal text-[var(--color-ink-3)]">
                {' '}
                / {formatMoney(data.totalLimitMinor, { currency, signDisplay: 'never' })}
              </span>
            </p>
            <ProgressBar
              ratio={data.totalLimitMinor === 0 ? 0 : data.totalSpentMinor / data.totalLimitMinor}
              tone={
                data.totalSpentMinor > data.totalLimitMinor
                  ? 'danger'
                  : data.totalSpentMinor / Math.max(1, data.totalLimitMinor) >= 0.8
                    ? 'warn'
                    : 'brand'
              }
              className="mt-3"
            />
          </Card>

          <SectionTitle
            action={
              <button
                type="button"
                onClick={() => setEditorOpen(true)}
                className="flex items-center gap-1 text-xs font-medium text-[var(--color-brand-ink)]"
              >
                <Plus size={13} aria-hidden /> Add
              </button>
            }
          >
            By category
          </SectionTitle>

          <ul className="flex flex-col gap-2">
            {data.progress.map((p) => {
              const pace = paceMessage(p, currency);
              return (
                <li key={p.budgetId}>
                  <Card>
                    <button
                      type="button"
                      className="w-full text-left"
                      onClick={() => {
                        setFilterCategoryIds([p.categoryId]);
                        navigate('/transactions');
                      }}
                    >
                      <div className="mb-1.5 flex items-baseline justify-between gap-2">
                        <span className="flex min-w-0 items-center gap-2">
                          <span
                            aria-hidden
                            className="h-2.5 w-2.5 shrink-0 rounded-full"
                            style={{ backgroundColor: p.color }}
                          />
                          <span className="truncate font-medium">{p.categoryName}</span>
                        </span>
                        <span className="shrink-0 text-sm tnum">
                          {formatMoney(p.spentMinor, { currency, signDisplay: 'never' })}
                          <span className="text-[var(--color-ink-3)]">
                            {' '}
                            / {formatMoney(p.effectiveLimitMinor, { currency, signDisplay: 'never' })}
                          </span>
                        </span>
                      </div>

                      <ProgressBar
                        ratio={Number.isFinite(p.ratio) ? p.ratio : 1}
                        tone={p.level === 'over' ? 'danger' : p.level === 'warn' ? 'warn' : 'brand'}
                      />

                      <div className="mt-1.5 flex flex-wrap items-baseline justify-between gap-x-3 text-xs">
                        <span
                          className={cn(
                            p.remainingMinor < 0
                              ? 'text-[var(--color-spend)]'
                              : 'text-[var(--color-ink-2)]',
                          )}
                        >
                          {p.remainingMinor < 0
                            ? `${formatMoney(-p.remainingMinor, { currency, signDisplay: 'never' })} over`
                            : `${formatMoney(p.remainingMinor, { currency, signDisplay: 'never' })} left`}
                          {p.rolloverInMinor !== 0 &&
                            ` · ${p.rolloverInMinor > 0 ? '+' : ''}${formatMoney(p.rolloverInMinor, {
                              currency,
                            })} rolled over`}
                        </span>
                        {pace && <span className="text-[var(--color-ink-3)]">{pace}</span>}
                      </div>
                    </button>

                    <div className="mt-2 flex justify-end gap-1 border-t border-[var(--color-line)] pt-2">
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={async () => {
                          await budgetsRepo.remove(p.budgetId);
                          toast('Budget removed', 'info');
                        }}
                      >
                        <Trash2 size={13} aria-hidden /> Remove
                      </Button>
                    </div>
                  </Card>
                </li>
              );
            })}
          </ul>
        </>
      )}

      <BudgetEditor open={editorOpen} onClose={() => setEditorOpen(false)} month={month} />
    </div>
  );
}

function BudgetEditor({
  open,
  onClose,
  month,
}: {
  open: boolean;
  onClose: () => void;
  month: string;
}) {
  const categories = useActiveCategories();
  const toast = useUiStore((s) => s.toast);
  const [categoryId, setCategoryId] = useState('');
  const [amount, setAmount] = useState('');
  const [rollover, setRollover] = useState(false);

  const spendCategories = useMemo(
    () => (categories ?? []).filter((c) => c.kind === 'expense' && !c.parentId),
    [categories],
  );

  const limit = parseMoneyToMinor(amount);

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="New budget"
      footer={
        <Button
          className="w-full"
          size="lg"
          disabled={!categoryId || limit === null || limit <= 0}
          onClick={async () => {
            if (!categoryId || limit === null) return;
            await budgetsRepo.create({
              categoryId,
              limitMinor: limit,
              effectiveFrom: month,
              rollover,
            });
            toast('Budget created', 'success');
            setCategoryId('');
            setAmount('');
            onClose();
          }}
        >
          Create budget
        </Button>
      }
    >
      <div className="flex flex-col gap-4">
        <Select
          label="Category"
          value={categoryId}
          onChange={(e) => setCategoryId(e.target.value)}
          hint="Subcategories roll up into their parent."
        >
          <option value="">Choose a category…</option>
          {spendCategories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </Select>

        <TextInput
          label="Monthly limit"
          inputMode="decimal"
          placeholder="400.00"
          value={amount}
          onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ''))}
        />

        <label className="flex items-start gap-2.5 text-sm">
          <input
            type="checkbox"
            checked={rollover}
            onChange={(e) => setRollover(e.target.checked)}
            className="mt-0.5 h-4 w-4"
          />
          <span>
            Roll unused budget into next month
            <span className="block text-xs text-[var(--color-ink-3)]">
              Overspending carries forward too, capped at one month's limit.
            </span>
          </span>
        </label>

        <p className="text-xs text-[var(--color-ink-3)]">
          Applies from {formatMonthKey(month)}. Changing the limit later starts a new period, so past
          months keep the limit they actually had.
        </p>
      </div>
    </Sheet>
  );
}
