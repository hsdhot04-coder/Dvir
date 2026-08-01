import { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, HelpCircle } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Select } from '@/components/ui/Field';
import type { InspectResult } from '@/providers/types';
import type { AmountMode, ImportProfile } from '@/domain/types';
import { DATE_FORMATS, parseDateWith } from '@/providers/csv/detectColumns';
import { resolveAmount, buildDescription } from '@/providers/csv/provider';
import { formatMoney } from '@/domain/money';
import { formatIsoDate } from '@/domain/dates';
import { cn } from '@/lib/cn';

type DraftProfile = Omit<ImportProfile, 'id' | 'createdAt' | 'useCount'>;

interface Props {
  inspection: InspectResult;
  profile: DraftProfile;
  onChange: (p: DraftProfile) => void;
  onConfirm: (p: DraftProfile) => void;
  busy: boolean;
}

const NONE = '__none__';

/**
 * Column mapping.
 *
 * The safety valve for the whole import design. Auto-detection scores headers
 * and value shapes, but NFCU's export columns vary by account type and change
 * over time, so the guess will eventually be wrong. Rather than fail silently,
 * everything is shown with its confidence and a live preview of the first rows
 * as they would actually be stored.
 */
export function MappingStep({ inspection, profile, onChange, onConfirm, busy }: Props) {
  const [local, setLocal] = useState<DraftProfile>(profile);
  const [dateConfirmed, setDateConfirmed] = useState(!inspection.dateFormatAmbiguous);

  const update = (patch: Partial<DraftProfile>) => {
    const next = { ...local, ...patch };
    setLocal(next);
    onChange(next);
  };

  const updateColumns = (patch: Partial<DraftProfile['columns']>) => {
    update({ columns: { ...local.columns, ...patch } });
  };

  const headers = inspection.headers;

  // Live preview: run the real mapping code over the sample rows, so what is on
  // screen is exactly what would be stored.
  const previewRows = useMemo(() => {
    return inspection.sampleRows.slice(0, 5).map((row) => {
      const rawDate = row[local.columns.postedDate] ?? '';
      const date = parseDateWith(local.dateFormat, rawDate);
      const amount = resolveAmount(row, local.amount);
      const fullProfile = { ...local, id: '', createdAt: 0, useCount: 0 } as ImportProfile;
      return {
        date,
        rawDate,
        amount: amount.ok ? amount.value : null,
        amountError: amount.ok ? null : amount.message,
        description: buildDescription(row, fullProfile),
      };
    });
  }, [inspection.sampleRows, local]);

  const dateOk = previewRows.every((r) => r.date !== null);
  const amountOk = previewRows.every((r) => r.amount !== null);
  const descriptionOk = previewRows.every((r) => r.description !== '');
  const canContinue = dateOk && amountOk && descriptionOk && dateConfirmed;

  return (
    <div className="flex flex-col gap-4">
      {inspection.dateFormatAmbiguous && !dateConfirmed && (
        <div className="rounded-xl border border-[var(--color-warn)]/50 bg-[var(--color-warn)]/10 p-3 text-sm">
          <p className="mb-1 flex items-center gap-1.5 font-medium">
            <AlertTriangle size={16} aria-hidden /> Which date format is this?
          </p>
          <p className="mb-2 text-[var(--color-ink-2)]">
            Every date in this file has a day of 12 or less, so <strong>03/04</strong> could be March
            4th or April 3rd. There is no way to tell from the file, so this one needs you.
          </p>
          <div className="flex flex-wrap gap-2">
            {(inspection.dateFormatCandidates ?? []).map((id) => {
              const sample = inspection.sampleRows[0]?.[local.columns.postedDate] ?? '';
              const parsed = parseDateWith(id, sample);
              return (
                <Button
                  key={id}
                  size="sm"
                  variant={local.dateFormat === id ? 'primary' : 'secondary'}
                  onClick={() => {
                    update({ dateFormat: id });
                    setDateConfirmed(true);
                  }}
                >
                  {DATE_FORMATS.find((f) => f.id === id)?.label ?? id}
                  {parsed && ` → ${formatIsoDate(parsed)}`}
                </Button>
              );
            })}
          </div>
        </div>
      )}

      <FieldRow label="Date" confidence={inspection.confidence.postedDate}>
        <Select
          value={local.columns.postedDate}
          onChange={(e) => updateColumns({ postedDate: e.target.value })}
          aria-label="Date column"
        >
          {headers.map((h) => (
            <option key={h} value={h}>
              {h}
            </option>
          ))}
        </Select>
      </FieldRow>

      <FieldRow label="Date format">
        <Select
          value={local.dateFormat}
          onChange={(e) => {
            update({ dateFormat: e.target.value });
            setDateConfirmed(true);
          }}
          aria-label="Date format"
        >
          {DATE_FORMATS.map((f) => (
            <option key={f.id} value={f.id}>
              {f.label}
            </option>
          ))}
        </Select>
      </FieldRow>

      <FieldRow label="Description" confidence={inspection.confidence.description}>
        <Select
          value={local.columns.description}
          onChange={(e) => updateColumns({ description: e.target.value })}
          aria-label="Description column"
        >
          {headers.map((h) => (
            <option key={h} value={h}>
              {h}
            </option>
          ))}
        </Select>
      </FieldRow>

      <AmountEditor
        headers={headers}
        amount={local.amount}
        confidence={inspection.confidence.amount}
        onChange={(amount) => update({ amount })}
      />

      <FieldRow label="Memo (optional)">
        <Select
          value={local.columns.memo ?? NONE}
          onChange={(e) => updateColumns({ memo: e.target.value === NONE ? undefined : e.target.value })}
          aria-label="Memo column"
        >
          <option value={NONE}>— none —</option>
          {headers.map((h) => (
            <option key={h} value={h}>
              {h}
            </option>
          ))}
        </Select>
      </FieldRow>

      {/* Live preview of the first rows as they would be stored. */}
      <div>
        <p className="mb-1.5 text-sm font-medium">Preview</p>
        <div className="overflow-x-auto rounded-xl border border-[var(--color-line)]">
          <table className="w-full min-w-[26rem] text-sm">
            <thead>
              <tr className="border-b border-[var(--color-line)] text-left text-xs text-[var(--chart-muted)]">
                <th scope="col" className="px-3 py-2 font-medium">Date</th>
                <th scope="col" className="px-3 py-2 font-medium">Description</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--color-line)]">
              {previewRows.map((r, i) => (
                <tr key={i}>
                  <td className={cn('px-3 py-2', !r.date && 'text-[var(--color-spend)]')}>
                    {r.date ? formatIsoDate(r.date) : `? ${r.rawDate}`}
                  </td>
                  <td className="max-w-0 truncate px-3 py-2">
                    {r.description || <span className="text-[var(--color-spend)]">empty</span>}
                  </td>
                  <td
                    className={cn(
                      'px-3 py-2 text-right tnum',
                      r.amount === null
                        ? 'text-[var(--color-spend)]'
                        : r.amount > 0
                          ? 'text-[var(--color-income)]'
                          : '',
                    )}
                  >
                    {r.amount === null ? 'unreadable' : formatMoney(r.amount)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!amountOk && (
          <p className="mt-1.5 text-xs text-[var(--color-spend)]">
            {previewRows.find((r) => r.amountError)?.amountError}
          </p>
        )}
        <p className="mt-1.5 text-xs text-[var(--color-ink-3)]">
          Negative amounts are money leaving the account. If that looks backwards here, pick a
          different amount column — the next step will also ask you to confirm.
        </p>
      </div>

      <Button size="lg" disabled={!canContinue || busy} onClick={() => onConfirm(local)}>
        {busy ? 'Reading…' : 'Looks right — continue'}
      </Button>
      {!canContinue && (
        <p className="text-xs text-[var(--color-ink-3)]">
          {!dateConfirmed
            ? 'Confirm the date format above to continue.'
            : 'Every preview row needs a readable date, description and amount before continuing.'}
        </p>
      )}
    </div>
  );
}

function FieldRow({
  label,
  confidence,
  children,
}: {
  label: string;
  confidence?: number;
  children: React.ReactNode;
}) {
  return (
    <div>
      <div className="mb-1 flex items-center gap-1.5">
        <span className="text-sm font-medium text-[var(--color-ink-2)]">{label}</span>
        {confidence !== undefined && <ConfidenceBadge value={confidence} />}
      </div>
      {children}
    </div>
  );
}

function ConfidenceBadge({ value }: { value: number }) {
  if (value >= 0.8) {
    return (
      <span className="flex items-center gap-1 text-xs text-[var(--color-income)]">
        <CheckCircle2 size={12} aria-hidden /> detected
      </span>
    );
  }
  if (value >= 0.4) {
    return (
      <span className="flex items-center gap-1 text-xs text-[var(--color-warn)]">
        <HelpCircle size={12} aria-hidden /> best guess — check this
      </span>
    );
  }
  return (
    <span className="flex items-center gap-1 text-xs text-[var(--color-spend)]">
      <AlertTriangle size={12} aria-hidden /> please choose
    </span>
  );
}

function AmountEditor({
  headers,
  amount,
  confidence,
  onChange,
}: {
  headers: string[];
  amount: AmountMode;
  confidence?: number;
  onChange: (a: AmountMode) => void;
}) {
  return (
    <div className="rounded-xl border border-[var(--color-line)] p-3">
      <div className="mb-2 flex items-center gap-1.5">
        <span className="text-sm font-medium text-[var(--color-ink-2)]">Amount</span>
        {confidence !== undefined && <ConfidenceBadge value={confidence} />}
      </div>

      <Select
        value={amount.kind}
        onChange={(e) => {
          const kind = e.target.value as AmountMode['kind'];
          if (kind === 'single') onChange({ kind, amountColumn: headers[0] ?? '', negateAll: false });
          else if (kind === 'debit-credit')
            onChange({ kind, debitColumn: headers[0] ?? '', creditColumn: headers[1] ?? '' });
          else
            onChange({
              kind,
              amountColumn: headers[0] ?? '',
              typeColumn: headers[1] ?? '',
              debitValues: ['debit', 'dr', 'withdrawal'],
              creditValues: ['credit', 'cr', 'deposit'],
            });
        }}
        className="mb-2"
        aria-label="How amounts are stored"
      >
        <option value="single">One column with positive and negative values</option>
        <option value="debit-credit">Separate debit and credit columns</option>
        <option value="signed-by-type">One amount column plus a Debit/Credit type column</option>
      </Select>

      {amount.kind === 'single' && (
        <>
          <Select
            value={amount.amountColumn}
            onChange={(e) => onChange({ ...amount, amountColumn: e.target.value })}
            aria-label="Amount column"
          >
            {headers.map((h) => (
              <option key={h} value={h}>
                {h}
              </option>
            ))}
          </Select>
          <label className="mt-2 flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={amount.negateAll}
              onChange={(e) => onChange({ ...amount, negateAll: e.target.checked })}
              className="h-4 w-4"
            />
            Flip the sign of every amount
          </label>
        </>
      )}

      {amount.kind === 'debit-credit' && (
        <div className="flex flex-col gap-2">
          <Select
            label="Money out (debit)"
            value={amount.debitColumn}
            onChange={(e) => onChange({ ...amount, debitColumn: e.target.value })}
          >
            {headers.map((h) => (
              <option key={h} value={h}>
                {h}
              </option>
            ))}
          </Select>
          <Select
            label="Money in (credit)"
            value={amount.creditColumn}
            onChange={(e) => onChange({ ...amount, creditColumn: e.target.value })}
          >
            {headers.map((h) => (
              <option key={h} value={h}>
                {h}
              </option>
            ))}
          </Select>
        </div>
      )}

      {amount.kind === 'signed-by-type' && (
        <div className="flex flex-col gap-2">
          <Select
            label="Amount column"
            value={amount.amountColumn}
            onChange={(e) => onChange({ ...amount, amountColumn: e.target.value })}
          >
            {headers.map((h) => (
              <option key={h} value={h}>
                {h}
              </option>
            ))}
          </Select>
          <Select
            label="Type column"
            value={amount.typeColumn}
            onChange={(e) => onChange({ ...amount, typeColumn: e.target.value })}
          >
            {headers.map((h) => (
              <option key={h} value={h}>
                {h}
              </option>
            ))}
          </Select>
        </div>
      )}
    </div>
  );
}
