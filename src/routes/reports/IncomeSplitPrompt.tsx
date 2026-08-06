import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Split, X } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { db } from '@/db/db';
import { buildSeedCategories, INCOME_PARENT_ID, INCOME_SOURCE_IDS } from '@/db/seed';
import * as settingsRepo from '@/db/repositories/settings';
import { reapplyRules } from '@/services/categorize';
import { useUiStore } from '@/stores/uiStore';

/**
 * Offer to split a single "Income" category into named sources.
 *
 * New installs get the sources seeded. Existing databases must NOT — the seeder
 * is idempotent by design, and writing categories into a populated database
 * would resurrect ones the user had deliberately deleted. So this is an offer,
 * dismissible, shown only when it would actually change anything.
 */
export function IncomeSplitPrompt() {
  const toast = useUiStore((s) => s.toast);
  const [busy, setBusy] = useState(false);

  const state = useLiveQuery(async () => {
    const settings = await settingsRepo.get();
    if (settings.incomeSplitPromptDismissedAt) return null;

    const parent = await db.categories.get(INCOME_PARENT_ID);
    if (!parent) return null;

    const existing = await db.categories.bulkGet([...INCOME_SOURCE_IDS]);
    if (existing.every(Boolean)) return null;

    // Only worth offering if there is income to split in the first place.
    const incomeRows = (await db.transactions.toArray()).filter(
      (t) => !t.deletedAt && t.categoryId === INCOME_PARENT_ID,
    );
    if (incomeRows.length < 2) return null;

    return { count: incomeRows.length };
  }, [], undefined);

  if (!state) return null;

  async function accept(reapply: boolean) {
    setBusy(true);
    try {
      const sources = buildSeedCategories().filter((c) =>
        (INCOME_SOURCE_IDS as readonly string[]).includes(c.id),
      );
      await db.categories.bulkPut(sources);
      await settingsRepo.update({ incomeSplitPromptDismissedAt: Date.now() });
      if (reapply) {
        const result = await reapplyRules();
        toast(`Income sources added; ${result.changed} transactions recategorised`, 'success');
      } else {
        toast('Income sources added', 'success');
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-2xl border border-[var(--color-brand)]/40 bg-[var(--color-brand)]/10 p-3">
      <div className="flex gap-3">
        <Split size={18} className="mt-0.5 shrink-0 text-[var(--color-brand-ink)]" aria-hidden />
        <div className="grow text-sm">
          <p className="mb-1 font-medium">Split income into sources?</p>
          <p className="mb-2 text-[var(--color-ink-2)]">
            All {state.count} of your income transactions sit in one category, so the cash-flow
            diagram shows a single incoming band. Adding Paychecks, Business &amp; Freelance,
            Interest &amp; Dividends and Other Income lets it separate them.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={busy} onClick={() => void accept(true)}>
              Add and sort my income
            </Button>
            <Button size="sm" variant="secondary" disabled={busy} onClick={() => void accept(false)}>
              Just add the categories
            </Button>
          </div>
        </div>
        <button
          type="button"
          aria-label="Dismiss"
          className="h-fit shrink-0 rounded-lg p-1 text-[var(--color-ink-3)] hover:bg-[var(--color-surface-2)]"
          onClick={() => void settingsRepo.update({ incomeSplitPromptDismissedAt: Date.now() })}
        >
          <X size={16} aria-hidden />
        </button>
      </div>
    </div>
  );
}
