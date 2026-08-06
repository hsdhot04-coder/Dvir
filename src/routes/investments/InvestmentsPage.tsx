import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChartCandlestick, CirclePlus, Pencil } from 'lucide-react';
import { Card, EmptyState, SectionTitle, Badge } from '@/components/ui/misc';
import { Button } from '@/components/ui/Button';
import { Sheet } from '@/components/ui/Sheet';
import { TextInput, Select } from '@/components/ui/Field';
import { useAccounts, useHoldings, useSettings } from '@/hooks/useAppData';
import * as holdingsRepo from '@/db/repositories/holdings';
import * as balancesRepo from '@/db/repositories/balances';
import {
  formatQuantity,
  holdingValueMinor,
  parseQuantity,
  portfolioTotals,
  priceAgeDays,
} from '@/domain/holdings';
import { formatMoney, parseMoney } from '@/domain/money';
import { formatIsoDate, todayIso } from '@/domain/dates';
import type { Account, Holding } from '@/domain/types';
import { useUiStore } from '@/stores/uiStore';

/**
 * Past this, a hand-entered price is old enough that presenting a total without
 * comment would overstate what the app knows. There is no network here, so
 * nothing refreshes on its own.
 */
const PRICE_STALE_DAYS = 7;

export default function InvestmentsPage() {
  const accounts = useAccounts();
  const holdings = useHoldings();
  const settings = useSettings();
  const toast = useUiStore((s) => s.toast);
  const currency = settings?.currency ?? 'USD';
  const today = todayIso();

  const [editing, setEditing] = useState<Holding | 'new' | null>(null);

  const investmentAccounts = useMemo(
    () => (accounts ?? []).filter((a) => a.type === 'investment' && !a.archived),
    [accounts],
  );

  if (!accounts || !holdings) {
    return <p className="py-10 text-center text-sm text-[var(--color-ink-3)]">Loading…</p>;
  }

  const totals = portfolioTotals(holdings);
  const ageDays = priceAgeDays(holdings, today);
  const money = (v: number) => formatMoney(v, { currency });

  /**
   * Push the portfolio total into the account's balance history, so net worth
   * picks it up with no extra plumbing. Deliberately a button rather than an
   * automatic write: the prices here are hand-entered and possibly months old,
   * and silently restating net worth off them would be the app asserting more
   * than it knows.
   */
  const syncToNetWorth = async (account: Account) => {
    const mine = holdings.filter((h) => h.accountId === account.id && !h.archived);
    const value = portfolioTotals(mine);
    await balancesRepo.record({
      accountId: account.id,
      asOf: today,
      balanceMinor: value.valueMinor,
      note: `From ${value.count} holding${value.count === 1 ? '' : 's'} priced ${
        value.asOf ? `as of ${value.asOf}` : 'manually'
      }.`,
    });
    toast(`${account.name} balance set to ${money(value.valueMinor)}.`, 'success');
  };

  return (
    <div className="flex flex-col gap-5">
      <header className="flex items-center justify-between gap-2">
        <h1 className="text-lg font-semibold">Investments</h1>
        <Button
          size="sm"
          variant="secondary"
          onClick={() => setEditing('new')}
          disabled={investmentAccounts.length === 0}
        >
          <CirclePlus size={16} aria-hidden /> Add
        </Button>
      </header>

      {investmentAccounts.length === 0 ? (
        <Card>
          <EmptyState
            icon={<ChartCandlestick size={32} aria-hidden />}
            title="No investment account yet"
            body="Add an account of type Investment, then record what you hold in it. Prices are entered by hand — this app has no network access and does not fetch quotes."
            action={
              <Link to="/accounts">
                <Button>Go to accounts</Button>
              </Link>
            }
          />
        </Card>
      ) : (
        <>
          <Card className="text-center">
            <p className="text-sm text-[var(--color-ink-2)]">
              {/*
                * Not "market value". These are prices someone typed, and the
                * wording should not imply a live quote.
                */}
              Value at the prices you entered
            </p>
            <p className="my-1 text-4xl font-semibold">{money(totals.valueMinor)}</p>

            {totals.asOf === null ? (
              <p className="text-xs text-[var(--color-ink-3)]">Nothing recorded yet.</p>
            ) : (
              <p className="text-xs text-[var(--color-ink-3)]">
                Priced as of {formatIsoDate(totals.asOf, 'medium')}
                {ageDays !== null && ageDays > PRICE_STALE_DAYS && (
                  <span className="text-[var(--color-warn)]"> · {ageDays} days ago</span>
                )}
              </p>
            )}

            {/*
              * Gain is shown only when every holding carries a cost basis —
              * see portfolioTotals. A partial figure compares the whole
              * portfolio's value against part of its cost.
              */}
            {totals.gainMinor !== null ? (
              <p
                className={
                  totals.gainMinor >= 0
                    ? 'mt-2 text-sm font-medium text-[var(--color-income)]'
                    : 'mt-2 text-sm font-medium text-[var(--color-spend)]'
                }
              >
                {totals.gainMinor >= 0 ? '▲' : '▼'}{' '}
                {formatMoney(Math.abs(totals.gainMinor), { currency, signDisplay: 'never' })} against
                a cost basis of {money(totals.costBasisMinor)}
              </p>
            ) : totals.count > 0 ? (
              <p className="mt-2 text-xs text-[var(--color-ink-3)]">
                No return shown — add a cost basis to every holding and it appears here.
              </p>
            ) : null}
          </Card>

          {investmentAccounts.map((account) => {
            const mine = holdings.filter((h) => h.accountId === account.id);
            const accountTotals = portfolioTotals(mine);

            return (
              <section key={account.id}>
                <SectionTitle
                  action={
                    mine.length > 0 && (
                      <button
                        type="button"
                        onClick={() => syncToNetWorth(account)}
                        className="text-xs font-medium text-[var(--color-brand-ink)]"
                      >
                        Use as today&rsquo;s balance
                      </button>
                    )
                  }
                >
                  {account.name}
                </SectionTitle>

                {mine.length === 0 ? (
                  <Card>
                    <p className="py-4 text-center text-sm text-[var(--color-ink-3)]">
                      Nothing recorded in this account yet.
                    </p>
                  </Card>
                ) : (
                  <Card className="p-0">
                    <ul className="divide-y divide-[var(--color-line)]">
                      {mine.map((h) => {
                        const value = holdingValueMinor(h);
                        const gain =
                          h.costBasisMinor === undefined ? null : value - h.costBasisMinor;
                        return (
                          <li key={h.id} className="flex items-center gap-3 px-4 py-3">
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2">
                                {h.symbol && (
                                  <span className="tnum text-xs font-semibold text-[var(--color-ink-2)]">
                                    {h.symbol}
                                  </span>
                                )}
                                <span className="truncate text-sm">{h.name}</span>
                                {h.archived && <Badge>Sold</Badge>}
                              </div>
                              <p className="tnum text-xs text-[var(--color-ink-3)]">
                                {formatQuantity(h.quantityMilli)} ×{' '}
                                {formatMoney(h.priceMinor, { currency, signDisplay: 'never' })} · as
                                of {formatIsoDate(h.priceAsOf, 'short')}
                              </p>
                            </div>
                            <div className="shrink-0 text-right">
                              <p className="tnum font-medium">
                                {formatMoney(value, { currency, signDisplay: 'never' })}
                              </p>
                              {gain !== null && (
                                <p
                                  className={
                                    gain >= 0
                                      ? 'tnum text-xs text-[var(--color-income)]'
                                      : 'tnum text-xs text-[var(--color-spend)]'
                                  }
                                >
                                  {gain >= 0 ? '▲' : '▼'}{' '}
                                  {formatMoney(Math.abs(gain), { currency, signDisplay: 'never' })}
                                </p>
                              )}
                            </div>
                            <button
                              type="button"
                              onClick={() => setEditing(h)}
                              aria-label={`Edit ${h.name}`}
                              className="shrink-0 rounded-lg p-2 text-[var(--color-ink-3)] hover:bg-[var(--color-surface-2)]"
                            >
                              <Pencil size={16} aria-hidden />
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                    <p className="border-t border-[var(--color-line)] px-4 py-2 text-right text-xs text-[var(--color-ink-3)]">
                      {accountTotals.count} holding{accountTotals.count === 1 ? '' : 's'} ·{' '}
                      <span className="tnum">{money(accountTotals.valueMinor)}</span>
                    </p>
                  </Card>
                )}
              </section>
            );
          })}

          <p className="px-1 text-xs text-[var(--color-ink-3)]">
            Prices do not update on their own. This app has no network access by design, so every
            figure here is one you entered and is dated accordingly.
          </p>
        </>
      )}

      <HoldingSheet
        holding={editing}
        accounts={investmentAccounts}
        currency={currency}
        today={today}
        onClose={() => setEditing(null)}
      />
    </div>
  );
}

function HoldingSheet({
  holding,
  accounts,
  currency,
  today,
  onClose,
}: {
  holding: Holding | 'new' | null;
  accounts: Account[];
  currency: string;
  today: string;
  onClose: () => void;
}) {
  const toast = useUiStore((s) => s.toast);
  const isNew = holding === 'new';
  const existing = isNew ? null : holding;

  const [accountId, setAccountId] = useState('');
  const [symbol, setSymbol] = useState('');
  const [name, setName] = useState('');
  const [quantity, setQuantity] = useState('');
  const [price, setPrice] = useState('');
  const [asOf, setAsOf] = useState(today);
  const [basis, setBasis] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [key, setKey] = useState('');

  const formKey = existing?.id ?? (isNew ? 'new' : '');
  if (holding !== null && formKey !== key) {
    setKey(formKey);
    setAccountId(existing?.accountId ?? accounts[0]?.id ?? '');
    setSymbol(existing?.symbol ?? '');
    setName(existing?.name ?? '');
    setQuantity(existing ? formatQuantity(existing.quantityMilli) : '');
    setPrice(existing ? (existing.priceMinor / 100).toFixed(2) : '');
    setAsOf(existing?.priceAsOf ?? today);
    setBasis(existing?.costBasisMinor ? (existing.costBasisMinor / 100).toFixed(2) : '');
    setError(null);
  }

  const save = async () => {
    const trimmed = name.trim();
    if (trimmed === '' || accountId === '') return;

    const q = parseQuantity(quantity);
    if (q === null || q <= 0) {
      setError('Enter how many shares or units you hold.');
      return;
    }
    const p = parseMoney(price);
    if (!p.ok || p.value <= 0) {
      setError('Enter the price per share.');
      return;
    }
    const b = basis.trim() === '' ? null : parseMoney(basis);
    if (b !== null && !b.ok) {
      setError('That cost basis is not an amount.');
      return;
    }

    const patch = {
      accountId,
      name: trimmed,
      symbol: symbol.trim().toUpperCase() || undefined,
      quantityMilli: q,
      priceMinor: p.value,
      priceAsOf: asOf,
      costBasisMinor: b?.ok ? b.value : undefined,
    };

    if (existing) {
      await holdingsRepo.update(existing.id, patch);
      toast(`Saved ${trimmed}.`, 'success');
    } else {
      await holdingsRepo.create(patch);
      toast(`Added ${trimmed}.`, 'success');
    }
    onClose();
  };

  const preview =
    parseQuantity(quantity) !== null && parseMoney(price).ok
      ? holdingValueMinor({
          quantityMilli: parseQuantity(quantity)!,
          priceMinor: (parseMoney(price) as { ok: true; value: number }).value,
        })
      : null;

  return (
    <Sheet
      open={holding !== null}
      onClose={onClose}
      title={isNew ? 'Add a holding' : 'Edit holding'}
      footer={
        <div className="flex gap-2">
          {existing && (
            <Button
              variant="ghost"
              onClick={async () => {
                await holdingsRepo.remove(existing.id);
                toast(`${existing.name} removed.`);
                onClose();
              }}
            >
              Remove
            </Button>
          )}
          <Button className="flex-1" onClick={save} disabled={name.trim() === ''}>
            Save
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        {accounts.length > 1 && (
          <Select label="Account" value={accountId} onChange={(e) => setAccountId(e.target.value)}>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </Select>
        )}

        <div className="grid grid-cols-3 gap-3">
          <TextInput
            label="Symbol"
            value={symbol}
            onChange={(e) => setSymbol(e.target.value)}
            placeholder="VTI"
            className="col-span-1"
          />
          <TextInput
            label="Name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Total Market ETF"
            className="col-span-2"
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <TextInput
            label="Quantity"
            hint="Fractional shares are fine."
            value={quantity}
            onChange={(e) => {
              setQuantity(e.target.value);
              setError(null);
            }}
            inputMode="decimal"
          />
          <TextInput
            label={`Price per share (${currency})`}
            value={price}
            onChange={(e) => {
              setPrice(e.target.value);
              setError(null);
            }}
            inputMode="decimal"
            error={error ?? undefined}
          />
        </div>

        {preview !== null && (
          <p className="tnum -mt-1 text-sm text-[var(--color-ink-2)]">
            Worth {formatMoney(preview, { currency, signDisplay: 'never' })}
          </p>
        )}

        <TextInput
          label="Price as of"
          type="date"
          value={asOf}
          max={today}
          onChange={(e) => setAsOf(e.target.value)}
          hint="Shown next to the value everywhere. Nothing here updates on its own."
        />

        <TextInput
          label="Cost basis"
          hint="Optional — what you paid in total. Return is only shown when every holding has one."
          value={basis}
          onChange={(e) => setBasis(e.target.value)}
          inputMode="decimal"
        />
      </div>
    </Sheet>
  );
}
