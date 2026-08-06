import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { CirclePlus, Landmark, Pencil, TriangleAlert } from 'lucide-react';
import { Card, EmptyState, SectionTitle, Badge } from '@/components/ui/misc';
import { Button } from '@/components/ui/Button';
import { Sheet } from '@/components/ui/Sheet';
import { TextInput, Select } from '@/components/ui/Field';
import { NetWorthChart } from '@/components/charts/NetWorthChart';
import { useAccounts, useBalanceSnapshots, useSettings, useHoldings } from '@/hooks/useAppData';
import * as accountsRepo from '@/db/repositories/accounts';
import * as balancesRepo from '@/db/repositories/balances';
import {
  ACCOUNT_TYPE_LABELS,
  byDisplayOrder,
  countsTowardNetWorth,
  isLiability,
  isStale,
  netWorthAt,
  netWorthSeries,
  splitByCurrency,
  stalenessDays,
  STALE_AFTER_DAYS,
} from '@/domain/accounts';
import { portfolioTotals } from '@/domain/holdings';
import { formatMoney, parseMoney } from '@/domain/money';
import { addMonthKey, formatIsoDate, monthEnd, monthKeyToday, todayIso } from '@/domain/dates';
import type { Account, AccountType, IsoDate } from '@/domain/types';
import { useUiStore } from '@/stores/uiStore';

const TYPES: AccountType[] = [
  'checking',
  'savings',
  'credit',
  'cash',
  'loan',
  'investment',
  'property',
  'other',
];

/** Month-ends going back a year. Net worth is a monthly figure, not a daily one. */
function monthEnds(count: number): IsoDate[] {
  const end = monthKeyToday();
  const out: IsoDate[] = [];
  for (let i = count - 1; i >= 0; i--) out.push(monthEnd(addMonthKey(end, -i)));
  return out;
}

export default function AccountsPage() {
  const accounts = useAccounts();
  const snapshots = useBalanceSnapshots();
  const holdings = useHoldings();
  const settings = useSettings();
  const currency = settings?.currency ?? 'USD';
  const today = todayIso();

  const [editing, setEditing] = useState<Account | 'new' | null>(null);
  const [balanceFor, setBalanceFor] = useState<Account | null>(null);

  const view = useMemo(() => {
    if (!accounts || !snapshots) return null;

    const { included, excluded } = splitByCurrency(accounts, currency);
    const counted = included.filter(countsTowardNetWorth);
    const now = netWorthAt(counted, snapshots, today);
    const series = netWorthSeries(counted, snapshots, monthEnds(13));

    /*
     * The chart dashes from the point where the freshest contributing balance
     * has itself gone stale. Everything after that is the app repeating the last
     * thing it was told, and it should not look as confident as a fresh reading.
     */
    const freshest = counted
      .map((a) => stalenessDays(a.id, snapshots, today))
      .filter((d): d is number => d !== null)
      .sort((a, b) => a - b)[0];
    const staleFrom =
      freshest !== undefined && freshest > STALE_AFTER_DAYS
        ? series.find((p) => p.netMinor !== null)?.asOf ?? null
        : null;

    return { included, excluded, counted, now, series, staleFrom };
  }, [accounts, snapshots, currency, today]);

  if (!accounts || !snapshots || !view) {
    return <p className="py-10 text-center text-sm text-[var(--color-ink-3)]">Loading…</p>;
  }

  const sorted = [...accounts].sort(byDisplayOrder);
  const money = (v: number) => formatMoney(v, { currency });

  return (
    <div className="flex flex-col gap-5">
      <header className="flex items-center justify-between gap-2">
        <h1 className="text-lg font-semibold">Accounts</h1>
        <Button size="sm" variant="secondary" onClick={() => setEditing('new')}>
          <CirclePlus size={16} aria-hidden /> Add
        </Button>
      </header>

      {accounts.length === 0 ? (
        <Card>
          <EmptyState
            icon={<Landmark size={32} aria-hidden />}
            title="No accounts yet"
            body="Add the accounts you want to track — checking, savings, cards, a car loan, your home. Enter what each is worth and this page charts your net worth over time."
            action={<Button onClick={() => setEditing('new')}>Add an account</Button>}
          />
        </Card>
      ) : (
        <>
          <Card className="text-center">
            <p className="text-sm text-[var(--color-ink-2)]">Net worth</p>
            <p className="my-1 text-4xl font-semibold">
              {view.now.netMinor === null ? '—' : money(view.now.netMinor)}
            </p>
            <p className="text-xs text-[var(--color-ink-3)]">
              {money(view.now.assetsMinor)} in assets − {money(view.now.liabilitiesMinor)} owed
            </p>

            <div className="mt-4">
              <NetWorthChart points={view.series} currency={currency} staleFrom={view.staleFrom} />
            </div>

            {/*
              * Everything on this page was typed by hand, and a chart made of
              * carried-forward values looks exactly as authoritative as one made
              * of live data. Saying which accounts are missing or stale is the
              * entire integrity story here, so it sits under the number rather
              * than in a help page.
              */}
            <Disclosures
              accounts={view.counted}
              missingIds={view.now.missingAccountIds}
              snapshots={snapshots}
              excluded={view.excluded}
              currency={currency}
              today={today}
            />
          </Card>

          <section>
            <SectionTitle>Your accounts</SectionTitle>
            <Card className="p-0">
              <ul className="divide-y divide-[var(--color-line)]">
                {sorted.map((account) => {
                  const days = stalenessDays(account.id, snapshots, today);
                  const debt = isLiability(account);
                  const invested =
                    account.type === 'investment' && holdings
                      ? portfolioTotals(holdings.filter((h) => h.accountId === account.id))
                      : null;

                  return (
                    <li key={account.id} className="flex items-center gap-3 px-4 py-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="truncate font-medium">{account.name}</span>
                          {account.archived && <Badge>Archived</Badge>}
                          {!account.archived && !countsTowardNetWorth(account) && (
                            <Badge>Not counted</Badge>
                          )}
                        </div>
                        <p className="truncate text-xs text-[var(--color-ink-3)]">
                          {ACCOUNT_TYPE_LABELS[account.type]}
                          {account.mask ? ` ····${account.mask}` : ''}
                          {account.currency !== currency ? ` · ${account.currency}` : ''}
                          {days === null
                            ? ' · no balance yet'
                            : ` · as of ${formatIsoDate(
                                account.balanceAsOf ?? today,
                                'short',
                              )}${isStale(days) ? ' (stale)' : ''}`}
                        </p>
                        {invested && invested.count > 0 && (
                          <p className="text-xs text-[var(--color-ink-3)]">
                            {invested.count} holding{invested.count === 1 ? '' : 's'} worth{' '}
                            {money(invested.valueMinor)} ·{' '}
                            <Link to="/investments" className="text-[var(--color-brand-ink)]">
                              manage
                            </Link>
                          </p>
                        )}
                      </div>

                      <div className="shrink-0 text-right">
                        <p className="tnum font-medium">
                          {account.balanceMinor === undefined
                            ? '—'
                            : `${debt ? '−' : ''}${formatMoney(account.balanceMinor, {
                                currency: account.currency,
                                signDisplay: 'never',
                              })}`}
                        </p>
                        <button
                          type="button"
                          onClick={() => setBalanceFor(account)}
                          className="text-xs font-medium text-[var(--color-brand-ink)]"
                        >
                          Update balance
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={() => setEditing(account)}
                        aria-label={`Edit ${account.name}`}
                        className="shrink-0 rounded-lg p-2 text-[var(--color-ink-3)] hover:bg-[var(--color-surface-2)]"
                      >
                        <Pencil size={16} aria-hidden />
                      </button>
                    </li>
                  );
                })}
              </ul>
            </Card>
          </section>
        </>
      )}

      <AccountSheet
        account={editing}
        defaultCurrency={currency}
        onClose={() => setEditing(null)}
      />
      <BalanceSheet account={balanceFor} today={today} onClose={() => setBalanceFor(null)} />
    </div>
  );
}

function Disclosures({
  accounts,
  missingIds,
  snapshots,
  excluded,
  currency,
  today,
}: {
  accounts: Account[];
  missingIds: string[];
  snapshots: Parameters<typeof stalenessDays>[1];
  excluded: Account[];
  currency: string;
  today: IsoDate;
}) {
  const missing = accounts.filter((a) => missingIds.includes(a.id));
  const stale = accounts.filter(
    (a) => !missingIds.includes(a.id) && isStale(stalenessDays(a.id, snapshots, today)),
  );

  if (missing.length === 0 && stale.length === 0 && excluded.length === 0) return null;

  return (
    <div className="mt-3 space-y-1 border-t border-[var(--color-line)] pt-3 text-left text-xs text-[var(--color-ink-3)]">
      {missing.length > 0 && (
        <p>
          <TriangleAlert size={12} className="mr-1 inline" aria-hidden />
          Not in this total: {missing.map((a) => a.name).join(', ')} — no balance recorded yet.
        </p>
      )}
      {stale.length > 0 && (
        <p>
          Carrying forward a balance older than {STALE_AFTER_DAYS} days for{' '}
          {stale.map((a) => a.name).join(', ')}. The dashed part of the line is an estimate.
        </p>
      )}
      {excluded.length > 0 && (
        <p>
          {excluded.map((a) => `${a.name} (${a.currency})`).join(', ')}{' '}
          {excluded.length === 1 ? 'is' : 'are'} not counted — this app has no exchange rates, so it
          totals {currency} only.
        </p>
      )}
    </div>
  );
}

function AccountSheet({
  account,
  defaultCurrency,
  onClose,
}: {
  account: Account | 'new' | null;
  defaultCurrency: string;
  onClose: () => void;
}) {
  const toast = useUiStore((s) => s.toast);
  const isNew = account === 'new';
  const existing = isNew ? null : account;

  const [name, setName] = useState('');
  const [type, setType] = useState<AccountType>('checking');
  const [mask, setMask] = useState('');
  const [include, setInclude] = useState(true);
  const [key, setKey] = useState('');

  // Reset the form whenever a different account opens it.
  const formKey = existing?.id ?? (isNew ? 'new' : '');
  if (formKey !== key && account !== null) {
    setKey(formKey);
    setName(existing?.name ?? '');
    setType(existing?.type ?? 'checking');
    setMask(existing?.mask ?? '');
    setInclude(existing?.includeInNetWorth ?? true);
  }

  const save = async () => {
    const trimmed = name.trim();
    if (trimmed === '') return;
    if (existing) {
      await accountsRepo.update(existing.id, {
        name: trimmed,
        type,
        mask: mask.trim() || undefined,
        includeInNetWorth: include,
      });
      toast(`Saved ${trimmed}.`, 'success');
    } else {
      await accountsRepo.create({
        name: trimmed,
        type,
        currency: defaultCurrency,
        mask: mask.trim() || undefined,
      });
      if (!include) {
        const rows = await accountsRepo.list();
        const created = rows.find((a) => a.name === trimmed);
        if (created) await accountsRepo.update(created.id, { includeInNetWorth: false });
      }
      toast(`Added ${trimmed}.`, 'success');
    }
    onClose();
  };

  const archive = async () => {
    if (!existing) return;
    await accountsRepo.update(existing.id, { archived: !existing.archived });
    toast(existing.archived ? `${existing.name} restored.` : `${existing.name} archived.`);
    onClose();
  };

  return (
    <Sheet
      open={account !== null}
      onClose={onClose}
      title={isNew ? 'Add an account' : 'Edit account'}
      footer={
        <div className="flex gap-2">
          {existing && (
            <Button variant="ghost" onClick={archive}>
              {existing.archived ? 'Restore' : 'Archive'}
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
          placeholder="Navy Federal Checking"
          autoFocus
        />
        <Select label="Type" value={type} onChange={(e) => setType(e.target.value as AccountType)}>
          {TYPES.map((t) => (
            <option key={t} value={t}>
              {ACCOUNT_TYPE_LABELS[t]}
            </option>
          ))}
        </Select>
        <TextInput
          label="Last four digits"
          hint="Display only. Never store a full account number here."
          value={mask}
          onChange={(e) => setMask(e.target.value.replace(/\D/g, '').slice(0, 4))}
          inputMode="numeric"
        />
        <label className="flex items-start gap-3 text-sm">
          <input
            type="checkbox"
            checked={include}
            onChange={(e) => setInclude(e.target.checked)}
            className="mt-1 h-4 w-4"
          />
          <span>
            Count this account in net worth
            <span className="block text-xs text-[var(--color-ink-3)]">
              {isLiability({ type })
                ? 'Balances on this type are treated as money owed and subtracted.'
                : 'Balances on this type are treated as money held and added.'}
            </span>
          </span>
        </label>
      </div>
    </Sheet>
  );
}

function BalanceSheet({
  account,
  today,
  onClose,
}: {
  account: Account | null;
  today: IsoDate;
  onClose: () => void;
}) {
  const toast = useUiStore((s) => s.toast);
  const [amount, setAmount] = useState('');
  const [asOf, setAsOf] = useState(today);
  const [error, setError] = useState<string | null>(null);
  const [key, setKey] = useState('');

  if (account && account.id !== key) {
    setKey(account.id);
    setAmount(
      account.balanceMinor === undefined ? '' : (account.balanceMinor / 100).toFixed(2),
    );
    setAsOf(today);
    setError(null);
  }

  const save = async () => {
    if (!account) return;
    const parsed = parseMoney(amount);
    if (!parsed.ok) {
      setError(parsed.reason === 'empty' ? 'Enter a balance.' : 'That is not an amount.');
      return;
    }
    if (parsed.value < 0) {
      setError('Enter the balance as the positive number your statement shows.');
      return;
    }
    await balancesRepo.record({ accountId: account.id, asOf, balanceMinor: parsed.value });
    toast(`${account.name} updated.`, 'success');
    onClose();
  };

  const debt = account ? isLiability(account) : false;

  return (
    <Sheet
      open={account !== null}
      onClose={onClose}
      title={account ? `Update ${account.name}` : 'Update balance'}
      footer={
        <Button className="w-full" onClick={save}>
          Save balance
        </Button>
      }
    >
      <div className="flex flex-col gap-4">
        <TextInput
          label="Balance"
          /*
           * The sign rule, stated where it is entered. Every balance in this app
           * is the positive number on the statement; only net worth negates a
           * debt. Letting someone type −1200 for a card they owe would double the
           * negation and make their net worth rise as their debt grew.
           */
          hint={
            debt
              ? 'How much you owe, as a positive number. It is subtracted from net worth for you.'
              : 'How much is in the account right now.'
          }
          value={amount}
          onChange={(e) => {
            setAmount(e.target.value);
            setError(null);
          }}
          error={error ?? undefined}
          inputMode="decimal"
          autoFocus
        />
        <TextInput
          label="As of"
          type="date"
          value={asOf}
          max={today}
          onChange={(e) => setAsOf(e.target.value)}
          hint="Entering another balance for the same day replaces this one."
        />
      </div>
    </Sheet>
  );
}
