import { useEffect, useState } from 'react';
import { cn } from '@/lib/cn';
import { itemLabel } from '@/domain/checklist';
import type { DefectResolution, TicketDefect } from '@/domain/types';

/**
 * One defect on the mechanic's ticket: the driver's report on top, the
 * mechanic's call underneath. Tapping the active choice again clears it, so a
 * mis-tap is one tap to undo.
 */
export function DefectResolutionRow({
  defect,
  editable,
  onResolve,
}: {
  defect: TicketDefect;
  editable: boolean;
  onResolve: (resolution: DefectResolution | undefined, note: string | undefined) => void;
}) {
  /*
   * The note is committed on blur, not per keystroke: every commit is a Dexie
   * write that re-renders the live query, which would fight the caret while
   * the mechanic is still typing.
   */
  const [note, setNote] = useState(defect.mechanicNote ?? '');
  useEffect(() => setNote(defect.mechanicNote ?? ''), [defect.mechanicNote]);

  const choose = (resolution: DefectResolution) => {
    onResolve(defect.resolution === resolution ? undefined : resolution, note);
  };

  return (
    <div className="flex flex-col gap-2.5 px-4 py-3">
      <div>
        <p className="text-sm font-medium">
          {itemLabel(defect.itemId)}
          {defect.unit === 'trailer' && <span className="text-[var(--color-ink-3)]"> · trailer</span>}
        </p>
        {defect.note && <p className="text-sm text-[var(--color-ink-2)]">Driver: {defect.note}</p>}
      </div>

      {editable ? (
        <>
          <div className="flex gap-2">
            {(
              [
                ['repaired', 'Repaired'],
                ['no-repair-needed', 'No repair needed'],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                onClick={() => choose(value)}
                aria-pressed={defect.resolution === value}
                className={cn(
                  'min-h-[40px] flex-1 rounded-xl border text-sm font-medium transition-colors',
                  defect.resolution === value
                    ? 'border-[var(--color-income)] bg-[var(--color-income)]/10 text-[var(--color-income)]'
                    : 'border-[var(--color-line)] text-[var(--color-ink-2)]',
                )}
              >
                {label}
              </button>
            ))}
          </div>
          <input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            onBlur={() => {
              if (note !== (defect.mechanicNote ?? '')) onResolve(defect.resolution, note);
            }}
            placeholder="Work done / parts used…"
            aria-label={`Mechanic note for ${itemLabel(defect.itemId)}`}
            className="w-full rounded-xl border border-[var(--color-line)] bg-[var(--color-surface)] px-3 py-2 text-[16px] placeholder:text-[var(--color-ink-3)]"
          />
        </>
      ) : (
        <p className="text-sm">
          <span
            className={cn(
              'font-medium',
              defect.resolution ? 'text-[var(--color-income)]' : 'text-[var(--color-warn)]',
            )}
          >
            {defect.resolution === 'repaired'
              ? 'Repaired'
              : defect.resolution === 'no-repair-needed'
                ? 'No repair needed'
                : 'Unresolved'}
          </span>
          {defect.mechanicNote && (
            <span className="text-[var(--color-ink-2)]"> — {defect.mechanicNote}</span>
          )}
        </p>
      )}
    </div>
  );
}
