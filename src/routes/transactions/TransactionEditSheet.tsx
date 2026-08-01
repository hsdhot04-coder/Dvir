import { useEffect, useState } from 'react';
import { Sheet } from '@/components/ui/Sheet';
import { Button } from '@/components/ui/Button';
import { TextInput, Select, Field } from '@/components/ui/Field';
import { CategoryPicker } from '@/components/CategoryPicker';
import { Badge } from '@/components/ui/misc';
import { useActiveAccounts, useActiveCategories, useTransaction } from '@/hooks/useAppData';
import * as txnRepo from '@/db/repositories/transactions';
import { countPastForMerchant, learnAndApply } from '@/services/categorize';
import { minorToInputString, parseMoneyToMinor, formatMoney } from '@/domain/money';
import { formatIsoDate } from '@/domain/dates';
import { useUiStore } from '@/stores/uiStore';
import { displayMerchantName } from '@/domain/merchant/normalize';
import type { Uuid } from '@/domain/types';

interface Props {
  id: Uuid | null;
  onClose: () => void;
}

export function TransactionEditSheet({ id, onClose }: Props) {
  const txn = useTransaction(id);
  const categories = useActiveCategories();
  const accounts = useActiveAccounts();
  const toast = useUiStore((s) => s.toast);

  const [amount, setAmount] = useState('');
  const [direction, setDirection] = useState<'out' | 'in'>('out');
  const [date, setDate] = useState('');
  const [merchantName, setMerchantName] = useState('');
  const [categoryId, setCategoryId] = useState<Uuid | null>(null);
  const [accountId, setAccountId] = useState('');
  const [notes, setNotes] = useState('');
  const [excluded, setExcluded] = useState(false);

  /** Set when the user changes the category, offering to make it a standing rule. */
  const [learnPrompt, setLearnPrompt] = useState<{ categoryId: Uuid; pastCount: number } | null>(null);

  useEffect(() => {
    if (!txn) return;
    setAmount(minorToInputString(txn.amountMinor));
    setDirection(txn.amountMinor >= 0 ? 'in' : 'out');
    setDate(txn.postedDate);
    setMerchantName(txn.merchantName ?? txn.descriptionRaw);
    setCategoryId(txn.categoryId);
    setAccountId(txn.accountId);
    setNotes(txn.notes ?? '');
    setExcluded(txn.excluded ?? false);
    setLearnPrompt(null);
  }, [txn]);

  async function onCategoryChange(next: Uuid) {
    setCategoryId(next);
    if (!txn || next === txn.categoryId || !txn.merchantKey) return;
    const pastCount = await countPastForMerchant(txn.merchantKey, next);
    setLearnPrompt({ categoryId: next, pastCount });
  }

  async function save() {
    if (!txn) return;
    const magnitude = parseMoneyToMinor(amount);
    if (magnitude === null) return;
    const signed = direction === 'out' ? -Math.abs(magnitude) : Math.abs(magnitude);

    await txnRepo.update(txn.id, {
      amountMinor: signed,
      postedDate: date,
      merchantName: merchantName.trim() || undefined,
      accountId,
      notes: notes.trim() || undefined,
      excluded: excluded || undefined,
    });

    // Category changes always land as 'user', which no rule re-run will overwrite.
    if (categoryId && categoryId !== txn.categoryId) {
      await txnRepo.setCategory(txn.id, categoryId);
    }
    toast('Saved', 'success');
    onClose();
  }

  async function remove() {
    if (!txn) return;
    await txnRepo.softDelete(txn.id);
    toast('Deleted', 'info', {
      label: 'Undo',
      run: () => void txnRepo.restore(txn.id),
    });
    onClose();
  }

  const merchantLabel = txn?.merchantKey ? displayMerchantName(txn.merchantKey) : '';

  return (
    <Sheet
      open={id !== null && txn !== undefined}
      onClose={onClose}
      title="Edit transaction"
      footer={
        <div className="flex gap-2">
          <Button variant="danger" onClick={() => void remove()}>
            Delete
          </Button>
          <Button className="grow" onClick={() => void save()}>
            Save
          </Button>
        </div>
      }
    >
      {!txn ? null : (
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge tone={txn.source === 'import' ? 'brand' : 'neutral'}>
              {txn.source === 'import' ? 'Imported' : 'Manual'}
            </Badge>
            {txn.pending && <Badge tone="warn">Pending</Badge>}
            {txn.duplicateOfId && <Badge tone="danger">Possible duplicate</Badge>}
            {txn.recurringSeriesId && <Badge tone="brand">Recurring</Badge>}
            {txn.categorySource === 'user' && <Badge tone="good">Category set by you</Badge>}
          </div>

          <div className="flex gap-2">
            <TextInput
              label="Amount"
              inputMode="decimal"
              value={amount}
              onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ''))}
              className="grow"
            />
            <Select
              label="Direction"
              value={direction}
              onChange={(e) => setDirection(e.target.value as 'out' | 'in')}
              className="w-36"
            >
              <option value="out">Spent</option>
              <option value="in">Received</option>
            </Select>
          </div>

          <TextInput label="Date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />

          <TextInput
            label="Merchant"
            value={merchantName}
            onChange={(e) => setMerchantName(e.target.value)}
            hint={
              txn.descriptionRaw !== merchantName
                ? `From your bank: ${txn.descriptionRaw}`
                : undefined
            }
          />

          <Field label="Category">
            <CategoryPicker
              categories={categories ?? []}
              value={categoryId}
              onChange={(next) => void onCategoryChange(next)}
            />
          </Field>

          {learnPrompt && merchantLabel && (
            <div className="rounded-xl border border-[var(--color-brand)]/40 bg-[var(--color-brand)]/10 p-3 text-sm">
              <p className="mb-2">
                Always categorize <strong>{merchantLabel}</strong> this way?
              </p>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="ghost" onClick={() => setLearnPrompt(null)}>
                  Just this one
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={async () => {
                    await learnAndApply(txn.merchantKey, learnPrompt.categoryId, false);
                    setLearnPrompt(null);
                    toast('Rule saved', 'success');
                  }}
                >
                  Always
                </Button>
                {learnPrompt.pastCount > 0 && (
                  <Button
                    size="sm"
                    onClick={async () => {
                      const n = await learnAndApply(txn.merchantKey, learnPrompt.categoryId, true);
                      setLearnPrompt(null);
                      toast(`Rule saved, ${n} past transaction${n === 1 ? '' : 's'} updated`, 'success');
                    }}
                  >
                    Always + fix {learnPrompt.pastCount} past
                  </Button>
                )}
              </div>
            </div>
          )}

          {(accounts?.length ?? 0) > 1 && (
            <Select label="Account" value={accountId} onChange={(e) => setAccountId(e.target.value)}>
              {(accounts ?? []).map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </Select>
          )}

          <TextInput label="Note" value={notes} onChange={(e) => setNotes(e.target.value)} />

          <label className="flex items-start gap-2.5 text-sm">
            <input
              type="checkbox"
              checked={excluded}
              onChange={(e) => setExcluded(e.target.checked)}
              className="mt-0.5 h-4 w-4"
            />
            <span>
              Exclude from budgets and trends
              <span className="block text-xs text-[var(--color-ink-3)]">
                For reimbursed items, or a duplicate you want to keep on the record.
              </span>
            </span>
          </label>

          <dl className="rounded-xl bg-[var(--color-surface-2)] p-3 text-xs text-[var(--color-ink-2)]">
            <div className="flex justify-between gap-3 py-0.5">
              <dt>Original amount</dt>
              <dd className="tnum">{formatMoney(txn.amountMinor, { currency: txn.currency })}</dd>
            </div>
            <div className="flex justify-between gap-3 py-0.5">
              <dt>Posted</dt>
              <dd>{formatIsoDate(txn.postedDate)}</dd>
            </div>
            {txn.transactionDate && txn.transactionDate !== txn.postedDate && (
              <div className="flex justify-between gap-3 py-0.5">
                <dt>Authorized</dt>
                <dd>{formatIsoDate(txn.transactionDate)}</dd>
              </div>
            )}
            <div className="flex justify-between gap-3 py-0.5">
              <dt>Merchant key</dt>
              <dd className="truncate font-mono">{txn.merchantKey || '—'}</dd>
            </div>
          </dl>
        </div>
      )}
    </Sheet>
  );
}
