import { useEffect, useMemo, useState } from 'react';
import { Sheet } from '@/components/ui/Sheet';
import { Button } from '@/components/ui/Button';
import { TextInput, Select, Field } from '@/components/ui/Field';
import { MoneyInput } from '@/components/money/MoneyInput';
import { CategoryPicker } from '@/components/CategoryPicker';
import {
  useActiveAccounts,
  useActiveCategories,
  useRecentMerchants,
  useSettings,
} from '@/hooks/useAppData';
import * as txnRepo from '@/db/repositories/transactions';
import { parseMoneyToMinor } from '@/domain/money';
import { addDays, todayIso } from '@/domain/dates';
import { normalizeMerchant } from '@/domain/merchant/normalize';
import { categorizeDraft } from '@/services/categorize';
import { UNCATEGORIZED_ID } from '@/domain/types';
import { useUiStore } from '@/stores/uiStore';
import { cn } from '@/lib/cn';

interface Props {
  open: boolean;
  onClose: () => void;
}

type Direction = 'out' | 'in';

/**
 * Quick add.
 *
 * Optimised for the actual use case: standing at a register, logging what you
 * just spent. Amount is focused on open, the date defaults to today with
 * one-tap Yesterday, and the category grid is recents-first — the whole entry
 * is meant to take under ten seconds without scrolling.
 */
export function QuickAddSheet({ open, onClose }: Props) {
  const categories = useActiveCategories();
  const accounts = useActiveAccounts();
  const settings = useSettings();
  const recents = useRecentMerchants();
  const toast = useUiStore((s) => s.toast);

  const [amount, setAmount] = useState('');
  const [direction, setDirection] = useState<Direction>('out');
  const [date, setDate] = useState(todayIso());
  const [merchant, setMerchant] = useState('');
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [accountId, setAccountId] = useState<string>('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [touchedCategory, setTouchedCategory] = useState(false);

  // Reset on each open so a half-finished entry never leaks into the next one.
  useEffect(() => {
    if (!open) return;
    setAmount('');
    setDirection('out');
    setDate(todayIso());
    setMerchant('');
    setCategoryId(null);
    setNotes('');
    setError(null);
    setTouchedCategory(false);
  }, [open]);

  useEffect(() => {
    if (!accountId && settings?.defaultAccountId) setAccountId(settings.defaultAccountId);
    else if (!accountId && accounts?.[0]) setAccountId(accounts[0].id);
  }, [accountId, accounts, settings]);

  const recentCategoryIds = useMemo(
    () => [...new Set((recents ?? []).map((r) => r.categoryId))],
    [recents],
  );

  const merchantSuggestions = useMemo(() => {
    const q = merchant.trim().toLowerCase();
    if (q.length < 2) return [];
    return (recents ?? [])
      .filter((r) => r.merchantName.toLowerCase().includes(q))
      .slice(0, 4);
  }, [merchant, recents]);

  /**
   * Suggest a category from the rules and from this merchant's own history, but
   * never override a choice the user has already made in this form.
   */
  useEffect(() => {
    if (touchedCategory || merchant.trim().length < 3) return;
    let cancelled = false;
    void (async () => {
      const suggestion = await categorizeDraft({
        descriptionRaw: merchant,
        merchantKey: normalizeMerchant(merchant),
        amountMinor: direction === 'out' ? -1 : 1,
        accountId,
      });
      if (!cancelled && suggestion.categoryId !== UNCATEGORIZED_ID) {
        setCategoryId(suggestion.categoryId);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [merchant, direction, accountId, touchedCategory]);

  const parsed = parseMoneyToMinor(amount);
  const canSave = parsed !== null && parsed > 0 && accountId !== '' && merchant.trim() !== '';

  async function save(addAnother: boolean) {
    setError(null);
    const magnitude = parseMoneyToMinor(amount);
    if (magnitude === null || magnitude <= 0) {
      setError('Enter an amount greater than zero.');
      return;
    }
    if (!accountId) {
      setError('Choose an account.');
      return;
    }
    if (merchant.trim() === '') {
      setError('Enter where the money went.');
      return;
    }

    setSaving(true);
    try {
      const signed = direction === 'out' ? -magnitude : magnitude;
      const resolved =
        categoryId ??
        (
          await categorizeDraft({
            descriptionRaw: merchant,
            merchantKey: normalizeMerchant(merchant),
            amountMinor: signed,
            accountId,
          })
        ).categoryId;

      const created = await txnRepo.create({
        accountId,
        postedDate: date,
        amountMinor: signed,
        descriptionRaw: merchant.trim(),
        categoryId: resolved,
        categorySource: categoryId ? 'user' : 'rule',
        notes: notes.trim() || undefined,
        currency: settings?.currency ?? 'USD',
        source: 'manual',
      });

      toast('Expense added', 'success', {
        label: 'Undo',
        run: () => void txnRepo.hardDelete(created.id),
      });

      if (addAnother) {
        setAmount('');
        setMerchant('');
        setNotes('');
        setTouchedCategory(false);
      } else {
        onClose();
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save.');
    } finally {
      setSaving(false);
    }
  }

  const today = todayIso();
  const yesterday = addDays(today, -1);

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={direction === 'out' ? 'Add expense' : 'Add income'}
      footer={
        <div className="flex gap-2">
          <Button variant="secondary" size="lg" className="flex-1" disabled={!canSave || saving} onClick={() => void save(true)}>
            Save & add
          </Button>
          <Button size="lg" className="flex-1" disabled={!canSave || saving} onClick={() => void save(false)}>
            Save
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        {/* Direction */}
        <div className="flex gap-1 rounded-xl bg-[var(--color-surface-3)] p-1" role="tablist">
          {(['out', 'in'] as const).map((d) => (
            <button
              key={d}
              type="button"
              role="tab"
              aria-selected={direction === d}
              onClick={() => setDirection(d)}
              className={cn(
                'flex-1 rounded-lg py-2 text-sm font-medium transition-colors',
                direction === d
                  ? 'bg-[var(--color-surface)] text-[var(--color-ink)] shadow-sm'
                  : 'text-[var(--color-ink-2)]',
              )}
            >
              {d === 'out' ? 'Spent' : 'Received'}
            </button>
          ))}
        </div>

        <MoneyInput
          value={amount}
          onChange={setAmount}
          autoFocus={open}
          aria-label="Amount"
          currencySymbol={settings?.currency === 'EUR' ? '€' : '$'}
        />

        {/* Date: one tap for the two cases that cover almost everything. */}
        <Field label="Date">
          <div className="flex gap-2">
            {[
              { label: 'Today', value: today },
              { label: 'Yesterday', value: yesterday },
            ].map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setDate(opt.value)}
                className={cn(
                  'rounded-xl border px-3 py-2 text-sm font-medium transition-colors',
                  date === opt.value
                    ? 'border-[var(--color-brand)] bg-[var(--color-brand)]/10 text-[var(--color-brand-ink)]'
                    : 'border-[var(--color-line)] text-[var(--color-ink-2)]',
                )}
              >
                {opt.label}
              </button>
            ))}
            <input
              type="date"
              value={date}
              max={today}
              onChange={(e) => e.target.value && setDate(e.target.value)}
              aria-label="Pick a date"
              className="min-h-[44px] grow rounded-xl border border-[var(--color-line)] bg-[var(--color-surface)] px-3 text-[16px]"
            />
          </div>
        </Field>

        <div className="relative">
          <TextInput
            label={direction === 'out' ? 'Where' : 'From'}
            placeholder={direction === 'out' ? 'Blue Bottle Coffee' : 'Paycheck'}
            value={merchant}
            onChange={(e) => setMerchant(e.target.value)}
            autoComplete="off"
          />
          {merchantSuggestions.length > 0 && (
            <ul className="absolute inset-x-0 top-full z-10 mt-1 overflow-hidden rounded-xl border border-[var(--color-line)] bg-[var(--color-surface)] shadow-lg">
              {merchantSuggestions.map((s) => (
                <li key={s.merchantKey}>
                  <button
                    type="button"
                    className="w-full px-3 py-2.5 text-left text-sm hover:bg-[var(--color-surface-2)]"
                    onClick={() => {
                      setMerchant(s.merchantName);
                      if (!touchedCategory) setCategoryId(s.categoryId);
                    }}
                  >
                    {s.merchantName}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <Field label="Category">
          <CategoryPicker
            categories={categories ?? []}
            value={categoryId}
            onChange={(id) => {
              setCategoryId(id);
              setTouchedCategory(true);
            }}
            recentIds={recentCategoryIds}
            kinds={direction === 'out' ? ['expense', 'transfer'] : ['income', 'transfer']}
          />
        </Field>

        {(accounts?.length ?? 0) > 1 && (
          <Select label="Account" value={accountId} onChange={(e) => setAccountId(e.target.value)}>
            {(accounts ?? []).map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </Select>
        )}

        <TextInput
          label="Note"
          placeholder="Optional"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
        />

        {error && <p className="text-sm text-[var(--color-spend)]">{error}</p>}
      </div>
    </Sheet>
  );
}
