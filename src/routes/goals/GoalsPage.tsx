import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { CirclePlus, Flag, Pencil } from 'lucide-react';
import { Card, EmptyState, ProgressBar, SectionTitle, Badge } from '@/components/ui/misc';
import { Button } from '@/components/ui/Button';
import { Sheet } from '@/components/ui/Sheet';
import { TextInput, Select, Field } from '@/components/ui/Field';
import { useAccounts, useBalanceSnapshots, useGoals, useSettings } from '@/hooks/useAppData';
import * as goalsRepo from '@/db/repositories/goals';
import { byGoalOrder, goalProgress, type GoalProgress } from '@/domain/goals';
import { ACCOUNT_TYPE_LABELS, byDisplayOrder } from '@/domain/accounts';
import { formatMoney, parseMoney } from '@/domain/money';
import { formatIsoDate, todayIso } from '@/domain/dates';
import type { Goal, GoalKind } from '@/domain/types';
import { useUiStore } from '@/stores/uiStore';

export default function GoalsPage() {
  const goals = useGoals();
  const accounts = useAccounts();
  const snapshots = useBalanceSnapshots();
  const settings = useSettings();
  const currency = settings?.currency ?? 'USD';
  const today = todayIso();

  const [editing, setEditing] = useState<Goal | 'new' | null>(null);

  const progress = useMemo(() => {
    if (!goals || !accounts || !snapshots) return null;
    return goals
      .filter((g) => !g.archived)
      .map((g) => goalProgress(g, accounts, snapshots, today))
      .sort(byGoalOrder);
  }, [goals, accounts, snapshots, today]);

  if (!goals || !accounts || !snapshots || !progress) {
    return <p className="py-10 text-center text-sm text-[var(--color-ink-3)]">Loading…</p>;
  }

  return (
    <div className="flex flex-col gap-5">
      <header className="flex items-center justify-between gap-2">
        <h1 className="text-lg font-semibold">Goals</h1>
        <Button size="sm" variant="secondary" onClick={() => setEditing('new')} disabled={accounts.length === 0}>
          <CirclePlus size={16} aria-hidden /> Add
        </Button>
      </header>

      {accounts.length === 0 ? (
        <Card>
          <EmptyState
            icon={<Flag size={32} aria-hidden />}
            title="Add an account first"
            body="A goal tracks the balance of one or more accounts, so there has to be an account to point it at."
            action={
              <Link to="/accounts">
                <Button>Go to accounts</Button>
              </Link>
            }
          />
        </Card>
      ) : progress.length === 0 ? (
        <Card>
          <EmptyState
            icon={<Flag size={32} aria-hidden />}
            title="No goals yet"
            body="Set a target — three months of expenses saved, a card paid off — and this page tracks it against your real balances."
            action={<Button onClick={() => setEditing('new')}>Set a goal</Button>}
          />
        </Card>
      ) : (
        <ul className="flex flex-col gap-3">
          {progress.map((p) => (
            <li key={p.goal.id}>
              <GoalCard progress={p} currency={currency} onEdit={() => setEditing(p.goal)} />
            </li>
          ))}
        </ul>
      )}

      {goals.some((g) => g.archived) && (
        <section>
          <SectionTitle>Archived</SectionTitle>
          <Card className="p-0">
            <ul className="divide-y divide-[var(--color-line)]">
              {goals
                .filter((g) => g.archived)
                .map((g) => (
                  <li key={g.id} className="flex items-center justify-between gap-3 px-4 py-3">
                    <span className="truncate text-sm text-[var(--color-ink-2)]">{g.name}</span>
                    <Button size="sm" variant="ghost" onClick={() => goalsRepo.archive(g.id, false)}>
                      Restore
                    </Button>
                  </li>
                ))}
            </ul>
          </Card>
        </section>
      )}

      <GoalSheet
        goal={editing}
        accounts={[...accounts].sort(byDisplayOrder).filter((a) => !a.archived)}
        currency={currency}
        onClose={() => setEditing(null)}
      />
    </div>
  );
}

function GoalCard({
  progress,
  currency,
  onEdit,
}: {
  progress: GoalProgress;
  currency: string;
  onEdit: () => void;
}) {
  const { goal } = progress;
  const money = (v: number) => formatMoney(v, { currency, signDisplay: 'never' });

  return (
    <Card>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h3 className="truncate font-medium">{goal.name}</h3>
            {progress.done && <Badge tone="good">Reached</Badge>}
            {goal.kind === 'debt-payoff' && !progress.done && <Badge>Payoff</Badge>}
          </div>
          <p className="text-xs text-[var(--color-ink-3)]">
            {money(progress.currentMinor)} of {money(progress.targetMinor)}
            {goal.targetDate && ` · by ${formatIsoDate(goal.targetDate, 'medium')}`}
          </p>
        </div>
        <button
          type="button"
          onClick={onEdit}
          aria-label={`Edit ${goal.name}`}
          className="shrink-0 rounded-lg p-2 text-[var(--color-ink-3)] hover:bg-[var(--color-surface-2)]"
        >
          <Pencil size={16} aria-hidden />
        </button>
      </div>

      <div className="mt-3">
        <ProgressBar
          ratio={progress.ratio ?? 0}
          tone={progress.done ? 'brand' : progress.daysLeft !== null && progress.daysLeft < 0 ? 'warn' : 'brand'}
        />
      </div>

      <div className="mt-2 flex flex-wrap items-baseline justify-between gap-x-3 text-xs">
        <span className="tnum text-[var(--color-ink-2)]">
          {progress.ratio === null ? 'No target set' : `${Math.round(progress.ratio * 100)}%`}
          {!progress.done && ` · ${money(progress.remainingMinor)} to go`}
        </span>

        {/*
          * Pace, only when it means something. A goal with no date, or one whose
          * date has passed, gets a plain statement instead of a fabricated
          * monthly figure.
          */}
        {progress.done ? (
          <span className="text-[var(--color-income)]">Done</span>
        ) : progress.perMonthMinor !== null ? (
          <span className="text-[var(--color-ink-3)]">
            {money(progress.perMonthMinor)}/month to land on time
          </span>
        ) : progress.daysLeft !== null && progress.daysLeft < 0 ? (
          <span className="text-[var(--color-warn)]">
            Target date passed {Math.abs(progress.daysLeft)} days ago
          </span>
        ) : null}
      </div>

      {progress.missingCount > 0 && (
        <p className="mt-2 text-xs text-[var(--color-warn)]">
          {progress.missingCount} of this goal&rsquo;s accounts {progress.missingCount === 1 ? 'has' : 'have'} no
          balance recorded, so this is an undercount.
        </p>
      )}
    </Card>
  );
}

function GoalSheet({
  goal,
  accounts,
  currency,
  onClose,
}: {
  goal: Goal | 'new' | null;
  accounts: ReturnType<typeof useAccounts> extends undefined ? never : NonNullable<ReturnType<typeof useAccounts>>;
  currency: string;
  onClose: () => void;
}) {
  const toast = useUiStore((s) => s.toast);
  const isNew = goal === 'new';
  const existing = isNew ? null : goal;

  const [name, setName] = useState('');
  const [kind, setKind] = useState<GoalKind>('savings');
  const [target, setTarget] = useState('');
  const [starting, setStarting] = useState('');
  const [date, setDate] = useState('');
  const [ids, setIds] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [key, setKey] = useState('');

  const formKey = existing?.id ?? (isNew ? 'new' : '');
  if (goal !== null && formKey !== key) {
    setKey(formKey);
    setName(existing?.name ?? '');
    setKind(existing?.kind ?? 'savings');
    setTarget(existing ? (existing.targetMinor / 100).toFixed(2) : '');
    setStarting(existing?.startingMinor ? (existing.startingMinor / 100).toFixed(2) : '');
    setDate(existing?.targetDate ?? '');
    setIds(existing?.accountIds ?? []);
    setError(null);
  }

  const save = async () => {
    const trimmed = name.trim();
    if (trimmed === '') return;
    if (ids.length === 0) {
      setError('Pick at least one account for this goal to track.');
      return;
    }
    const parsedTarget = parseMoney(target);
    if (!parsedTarget.ok) {
      setError('Enter the amount you are aiming for.');
      return;
    }
    const parsedStart = starting.trim() === '' ? null : parseMoney(starting);
    if (parsedStart !== null && !parsedStart.ok) {
      setError('That starting balance is not an amount.');
      return;
    }

    const patch = {
      name: trimmed,
      kind,
      targetMinor: parsedTarget.value,
      accountIds: ids,
      startingMinor: parsedStart?.ok ? parsedStart.value : undefined,
      targetDate: date || undefined,
    };

    if (existing) {
      await goalsRepo.update(existing.id, patch);
      toast(`Saved ${trimmed}.`, 'success');
    } else {
      await goalsRepo.create(patch);
      toast(`Tracking ${trimmed}.`, 'success');
    }
    onClose();
  };

  const toggle = (id: string) =>
    setIds((current) => (current.includes(id) ? current.filter((x) => x !== id) : [...current, id]));

  return (
    <Sheet
      open={goal !== null}
      onClose={onClose}
      title={isNew ? 'Set a goal' : 'Edit goal'}
      footer={
        <div className="flex gap-2">
          {existing && (
            <Button
              variant="ghost"
              onClick={async () => {
                await goalsRepo.archive(existing.id, true);
                toast(`${existing.name} archived.`);
                onClose();
              }}
            >
              Archive
            </Button>
          )}
          <Button className="flex-1" onClick={save} disabled={name.trim() === ''}>
            Save
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        <TextInput
          label="Name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Emergency fund"
          autoFocus
        />

        <Select label="Kind" value={kind} onChange={(e) => setKind(e.target.value as GoalKind)}>
          <option value="savings">Save up to an amount</option>
          <option value="debt-payoff">Pay a balance down</option>
        </Select>

        <TextInput
          label={kind === 'savings' ? 'Target amount' : 'Target balance'}
          hint={
            kind === 'savings'
              ? `How much you want to have, in ${currency}.`
              : 'Usually 0 — the balance you want to get down to.'
          }
          value={target}
          onChange={(e) => {
            setTarget(e.target.value);
            setError(null);
          }}
          inputMode="decimal"
        />

        {kind === 'debt-payoff' && (
          <TextInput
            label="Starting balance"
            /*
             * Without this there is no denominator for a payoff: progress is
             * "how much of the original debt is gone", and the original debt is
             * not something the app can know after the fact.
             */
            hint="What you owed when you started. Progress is measured from here — without it the bar sits at 0%."
            value={starting}
            onChange={(e) => setStarting(e.target.value)}
            inputMode="decimal"
          />
        )}

        <TextInput
          label="Target date"
          type="date"
          value={date}
          onChange={(e) => setDate(e.target.value)}
          hint="Optional. With a date, the goal shows what to put aside each month."
        />

        <Field label="Accounts" error={error ?? undefined}>
          <div className="flex flex-col gap-1 rounded-xl border border-[var(--color-line)] p-1">
            {accounts.map((a) => (
              <label
                key={a.id}
                className="flex items-center gap-3 rounded-lg px-2 py-2 text-sm hover:bg-[var(--color-surface-2)]"
              >
                <input
                  type="checkbox"
                  checked={ids.includes(a.id)}
                  onChange={() => {
                    toggle(a.id);
                    setError(null);
                  }}
                  className="h-4 w-4"
                />
                <span className="min-w-0 flex-1 truncate">{a.name}</span>
                <span className="shrink-0 text-xs text-[var(--color-ink-3)]">
                  {ACCOUNT_TYPE_LABELS[a.type]}
                </span>
              </label>
            ))}
          </div>
        </Field>
      </div>
    </Sheet>
  );
}
