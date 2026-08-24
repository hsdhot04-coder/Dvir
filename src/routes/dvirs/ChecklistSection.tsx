import { CircleAlert } from 'lucide-react';
import { cn } from '@/lib/cn';
import { categoriesFor, type UnitKind } from '@/domain/checklist';
import type { DefectUnit } from '@/domain/types';
import { defectKey, type MarkedDefect } from './draft';

/**
 * The walk-through checklist for one unit. Every item defaults to OK — a tap
 * flips it to defective and reveals its note field. The common case (nothing
 * wrong) therefore costs zero taps here.
 */
export function ChecklistSection({
  unitKind,
  unit,
  title,
  marked,
  onToggle,
  onNote,
}: {
  unitKind: UnitKind;
  unit: DefectUnit;
  title: string;
  marked: Map<string, MarkedDefect>;
  onToggle: (unit: DefectUnit, itemId: string) => void;
  onNote: (unit: DefectUnit, itemId: string, note: string) => void;
}) {
  return (
    <section className="flex flex-col gap-4">
      <h2 className="px-1 text-sm font-semibold uppercase tracking-wide text-[var(--color-ink-3)]">
        {title}
      </h2>
      {categoriesFor(unitKind).map((group) => (
        <div key={group.category}>
          <p className="px-1 pb-1.5 text-xs font-medium text-[var(--color-ink-2)]">{group.category}</p>
          <div className="overflow-hidden rounded-2xl border border-[var(--color-line)] bg-[var(--color-surface)]">
            {group.items.map((item) => {
              const defect = marked.get(defectKey(unit, item.id));
              return (
                <div key={item.id} className="border-b border-[var(--color-line)] last:border-b-0">
                  <button
                    type="button"
                    onClick={() => onToggle(unit, item.id)}
                    aria-pressed={Boolean(defect)}
                    className={cn(
                      'flex min-h-[48px] w-full items-center justify-between gap-3 px-4 py-3 text-left text-sm',
                      defect ? 'bg-[var(--color-warn)]/10' : 'active:bg-[var(--color-surface-2)]',
                    )}
                  >
                    <span className={cn(defect && 'font-medium')}>{item.label}</span>
                    {defect ? (
                      <span className="flex shrink-0 items-center gap-1 text-xs font-semibold text-[var(--color-warn)]">
                        <CircleAlert size={16} aria-hidden />
                        Defective
                      </span>
                    ) : (
                      <span className="shrink-0 text-xs text-[var(--color-ink-3)]">OK</span>
                    )}
                  </button>
                  {defect && (
                    <div className="px-4 pb-3">
                      <input
                        value={defect.note}
                        onChange={(e) => onNote(unit, item.id, e.target.value)}
                        placeholder="Describe the problem…"
                        aria-label={`Note for ${item.label}`}
                        className="w-full rounded-xl border border-[var(--color-line)] bg-[var(--color-surface)] px-3 py-2 text-[16px] placeholder:text-[var(--color-ink-3)]"
                      />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      ))}
    </section>
  );
}
