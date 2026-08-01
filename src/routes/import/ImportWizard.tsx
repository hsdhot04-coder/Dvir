import { useEffect, useState } from 'react';
import { Sheet } from '@/components/ui/Sheet';
import { Button } from '@/components/ui/Button';
import { Select, TextInput } from '@/components/ui/Field';
import { Badge } from '@/components/ui/misc';
import { useActiveAccounts, useCategories } from '@/hooks/useAppData';
import { getProvider } from '@/providers/registry';
import type { InspectResult, PullResult, TransactionProvider } from '@/providers/types';
import type { ImportProfile, Uuid } from '@/domain/types';
import {
  buildPreview,
  commitImport,
  findPriorImport,
  findProfileByFingerprint,
  saveProfile,
  type ImportPreview,
} from '@/import/pipeline';
import { signLooksInverted } from '@/domain/dedup/stage';
import { hashFile } from '@/lib/hash';
import { formatIsoDate } from '@/domain/dates';
import { formatMoney } from '@/domain/money';
import * as accountsRepo from '@/db/repositories/accounts';
import { useUiStore } from '@/stores/uiStore';
import { MappingStep } from './MappingStep';
import { PreviewStep } from './PreviewStep';

type Step = 'inspecting' | 'account' | 'mapping' | 'sign' | 'preview' | 'summary' | 'error';

interface Props {
  file: File;
  onClose: () => void;
}

function detectProvider(file: File): TransactionProvider {
  const name = file.name.toLowerCase();
  if (name.endsWith('.ofx') || name.endsWith('.qfx')) return getProvider('file-ofx')!;
  return getProvider('file-csv')!;
}

export function ImportWizard({ file, onClose }: Props) {
  const accounts = useActiveAccounts();
  const categories = useCategories();
  const toast = useUiStore((s) => s.toast);

  const [step, setStep] = useState<Step>('inspecting');
  const [error, setError] = useState<string | null>(null);
  const [provider, setProvider] = useState<TransactionProvider | null>(null);
  const [inspection, setInspection] = useState<InspectResult | null>(null);
  const [profile, setProfile] = useState<Omit<ImportProfile, 'id' | 'createdAt' | 'useCount'> | null>(null);
  const [savedProfileId, setSavedProfileId] = useState<Uuid | undefined>();
  const [accountId, setAccountId] = useState<Uuid>('');
  const [newAccountName, setNewAccountName] = useState('');
  const [pull, setPull] = useState<PullResult | null>(null);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [invertSign, setInvertSign] = useState(false);
  const [priorImportNote, setPriorImportNote] = useState<string | null>(null);
  const [fileHash, setFileHash] = useState<string>('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Awaited<ReturnType<typeof commitImport>> | null>(null);

  // --- Step 1: inspect the file and propose a mapping ---
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const p = detectProvider(file);
        const hash = await hashFile(file);
        const prior = await findPriorImport(hash);
        const inspected = await p.inspect!(file);
        const saved = await findProfileByFingerprint(inspected.headerFingerprint);

        if (cancelled) return;

        setProvider(p);
        setFileHash(hash);
        setInspection(inspected);
        setProfile(saved ? { ...saved } : inspected.proposedProfile);
        setSavedProfileId(saved?.id);
        if (prior) {
          // Warn, do not block: dedup will handle the overlap, and sometimes a
          // re-import is exactly what the user means to do.
          setPriorImportNote(
            `You imported this exact file on ${formatIsoDate(new Date(prior.importedAt).toISOString().slice(0, 10))}. Importing again is safe — duplicates will be skipped.`,
          );
        }
        setStep('account');
      } catch (e) {
        if (cancelled) return;
        setError(e instanceof Error ? e.message : 'Could not read that file.');
        setStep('error');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [file]);

  // Default the account selection once accounts load.
  useEffect(() => {
    if (accountId || !accounts?.length) return;
    const discovered = inspection?.accounts?.[0];
    if (discovered) {
      const match = accounts.find((a) => a.externalId === discovered.externalId);
      if (match) {
        setAccountId(match.id);
        return;
      }
      setNewAccountName(discovered.name);
    }
    setAccountId(accounts[0]!.id);
  }, [accounts, accountId, inspection]);

  async function goFromAccount() {
    if (!provider || !profile) return;
    setBusy(true);
    setError(null);
    try {
      let resolvedAccountId = accountId;

      // Link the file's account id to the chosen local account, so the next
      // import of the same statement selects it automatically.
      const discovered = inspection?.accounts?.[0];
      if (discovered && resolvedAccountId) {
        const account = await accountsRepo.get(resolvedAccountId);
        if (account && !account.externalId) {
          await accountsRepo.update(resolvedAccountId, {
            externalId: discovered.externalId,
            mask: discovered.mask,
            institution: account.institution ?? 'Navy Federal Credit Union',
          });
        }
      }

      if (!resolvedAccountId) {
        const created = await accountsRepo.create({ name: newAccountName || 'Imported account' });
        resolvedAccountId = created.id;
        setAccountId(created.id);
      }

      // OFX is self-describing, so there is nothing to map — go straight to the
      // data. CSV needs the mapping step.
      if (profile.format === 'ofx') {
        await runPull(resolvedAccountId, profile);
      } else {
        setStep('mapping');
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong.');
    } finally {
      setBusy(false);
    }
  }

  async function runPull(
    targetAccountId: Uuid,
    activeProfile: Omit<ImportProfile, 'id' | 'createdAt' | 'useCount'>,
    forceInvert?: boolean,
  ) {
    if (!provider) return;
    setBusy(true);
    setError(null);
    try {
      const saved = await saveProfile(activeProfile, savedProfileId);
      setSavedProfileId(saved.id);

      const pulled = await provider.pull({
        payload: { file, profile: saved, accountId: targetAccountId },
      });
      setPull(pulled);

      if (pulled.drafts.length === 0) {
        setError(
          pulled.errors[0]?.message ??
            'No transactions could be read from that file. Check the column mapping.',
        );
        setStep(activeProfile.format === 'csv' ? 'mapping' : 'error');
        return;
      }

      const shouldInvert = forceInvert ?? invertSign;

      // The sign-convention gate. Getting this wrong turns every expense into
      // income, so it is an explicit question rather than a silent guess.
      if (forceInvert === undefined && signLooksInverted(pulled.drafts)) {
        setStep('sign');
        return;
      }

      const built = await buildPreview(pulled.drafts, pulled.errors, targetAccountId, {
        invertSign: shouldInvert,
      });
      setPreview(built);
      setStep('preview');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not read that file.');
      setStep('error');
    } finally {
      setBusy(false);
    }
  }

  async function commit() {
    if (!preview || !provider) return;
    setBusy(true);
    try {
      const committed = await commitImport(preview, {
        accountId,
        providerId: provider.id,
        profileId: savedProfileId,
        fileName: file.name,
        fileHash,
      });
      setResult(committed);
      setStep('summary');
      toast(`Imported ${committed.inserted} transaction${committed.inserted === 1 ? '' : 's'}`, 'success');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save the import.');
    } finally {
      setBusy(false);
    }
  }

  const titles: Record<Step, string> = {
    inspecting: 'Reading file…',
    account: 'Which account?',
    mapping: 'Match up the columns',
    sign: 'Check the amounts',
    preview: 'Review before importing',
    summary: 'Import complete',
    error: 'Could not import',
  };

  return (
    <Sheet
      open
      onClose={onClose}
      title={titles[step]}
      size="lg"
      footer={
        step === 'account' ? (
          <Button className="w-full" size="lg" disabled={busy} onClick={() => void goFromAccount()}>
            {busy ? 'Reading…' : 'Continue'}
          </Button>
        ) : step === 'preview' ? (
          <div className="flex gap-2">
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button
              className="grow"
              size="lg"
              disabled={busy || (preview?.counts.toInsert ?? 0) + (preview?.counts.toUpdate ?? 0) === 0}
              onClick={() => void commit()}
            >
              {busy
                ? 'Importing…'
                : `Import ${preview?.counts.toInsert ?? 0} transaction${preview?.counts.toInsert === 1 ? '' : 's'}`}
            </Button>
          </div>
        ) : step === 'summary' ? (
          <Button className="w-full" size="lg" onClick={onClose}>
            Done
          </Button>
        ) : undefined
      }
    >
      {priorImportNote && step !== 'summary' && (
        <div className="mb-4 rounded-xl border border-[var(--color-warn)]/40 bg-[var(--color-warn)]/10 p-3 text-sm">
          {priorImportNote}
        </div>
      )}

      {error && (
        <div className="mb-4 rounded-xl border border-[var(--color-spend)]/40 bg-[var(--color-spend)]/10 p-3 text-sm">
          {error}
        </div>
      )}

      {step === 'inspecting' && (
        <p className="py-8 text-center text-sm text-[var(--color-ink-3)]">Reading {file.name}…</p>
      )}

      {step === 'account' && (
        <div className="flex flex-col gap-4">
          <p className="text-sm text-[var(--color-ink-2)]">
            {file.name} · {(file.size / 1024).toFixed(0)} KB
            {inspection?.format === 'ofx' && ' · OFX/QFX, no column mapping needed'}
          </p>

          {inspection?.accounts?.length ? (
            <div className="rounded-xl bg-[var(--color-surface-2)] p-3 text-sm">
              <p className="mb-1 font-medium">This file describes:</p>
              <ul className="text-[var(--color-ink-2)]">
                {inspection.accounts.map((a) => (
                  <li key={a.externalId}>
                    {a.name} ({a.type})
                    {a.balanceMinor !== undefined && ` · balance ${formatMoney(a.balanceMinor)}`}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          <Select
            label="Import into"
            value={accountId}
            onChange={(e) => setAccountId(e.target.value)}
            hint="Duplicate detection is scoped per account, so pick the one this statement belongs to."
          >
            {(accounts ?? []).map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
            <option value="">+ Create a new account</option>
          </Select>

          {accountId === '' && (
            <TextInput
              label="New account name"
              value={newAccountName}
              onChange={(e) => setNewAccountName(e.target.value)}
              placeholder="NFCU Everyday Checking"
            />
          )}
        </div>
      )}

      {step === 'mapping' && inspection && profile && (
        <MappingStep
          inspection={inspection}
          profile={profile}
          onChange={setProfile}
          busy={busy}
          onConfirm={(next) => {
            setProfile(next);
            void runPull(accountId, next);
          }}
        />
      )}

      {step === 'sign' && pull && (
        <SignStep
          samples={pull.drafts.slice(0, 3).map((d) => ({
            description: d.descriptionRaw,
            amountMinor: d.amountMinor,
          }))}
          onChoose={(inverted) => {
            setInvertSign(inverted);
            void runPull(accountId, profile!, inverted);
          }}
        />
      )}

      {step === 'preview' && preview && (
        <PreviewStep preview={preview} categories={categories ?? []} />
      )}

      {step === 'summary' && result && (
        <div className="flex flex-col gap-3 text-sm">
          <p className="text-base">
            <strong>{result.inserted}</strong> transactions added.
          </p>
          <dl className="rounded-xl bg-[var(--color-surface-2)] p-3">
            <Row label="Rows read from the file" value={String(preview?.counts.parsed ?? 0)} />
            <Row label="Added" value={String(result.inserted)} />
            {result.updated > 0 && <Row label="Updated (pending → posted)" value={String(result.updated)} />}
            <Row label="Duplicates skipped" value={String(result.skipped)} />
            {result.flagged > 0 && (
              <Row label="Flagged for review" value={String(result.flagged)} />
            )}
            <Row
              label="Rows that could not be read"
              value={String(preview?.counts.errors ?? 0)}
            />
          </dl>
          {(preview?.counts.errors ?? 0) > 0 && (
            <div>
              <p className="mb-1 font-medium text-[var(--color-warn)]">
                These rows were skipped, so your totals do not include them:
              </p>
              <ul className="max-h-40 overflow-y-auto rounded-lg bg-[var(--color-surface-2)] p-2 text-xs">
                {(preview?.errors ?? []).slice(0, 20).map((e, i) => (
                  <li key={i} className="py-0.5">
                    Row {e.row}: {e.message}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {result.flagged > 0 && (
            <p className="text-[var(--color-ink-2)]">
              {result.flagged} transaction{result.flagged === 1 ? '' : 's'} looked like a possible
              duplicate of something already recorded. They were imported and marked, rather than
              dropped — find them in Activity tagged “Possible duplicate”.
            </p>
          )}
        </div>
      )}
    </Sheet>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-3 py-0.5">
      <dt className="text-[var(--color-ink-2)]">{label}</dt>
      <dd className="font-medium tnum">{value}</dd>
    </div>
  );
}

/**
 * The sign-convention gate.
 *
 * Asked as "which of these is a purchase?" with real rows from the file rather
 * than as a checkbox labelled "invert amounts" — the user knows whether they
 * bought something at that merchant; they do not know what the app means by
 * inverting.
 */
function SignStep({
  samples,
  onChoose,
}: {
  samples: Array<{ description: string; amountMinor: number }>;
  onChoose: (inverted: boolean) => void;
}) {
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-[var(--color-ink-2)]">
        Most amounts in this file are positive, which usually means the export records purchases as
        positive numbers. Getting this backwards would count your spending as income, so please
        confirm.
      </p>

      <ul className="rounded-xl border border-[var(--color-line)] divide-y divide-[var(--color-line)]">
        {samples.map((s, i) => (
          <li key={i} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
            <span className="min-w-0 truncate">{s.description}</span>
            <span className="shrink-0 tnum">{formatMoney(s.amountMinor)}</span>
          </li>
        ))}
      </ul>

      <p className="text-sm font-medium">Are these purchases you made?</p>
      <div className="flex flex-col gap-2">
        <Button size="lg" onClick={() => onChoose(true)}>
          Yes — these are money going out
        </Button>
        <Button size="lg" variant="secondary" onClick={() => onChoose(false)}>
          No — these are money coming in
        </Button>
      </div>
      <p className="text-xs text-[var(--color-ink-3)]">
        <Badge tone="neutral">Tip</Badge> You can change this later per account in Settings.
      </p>
    </div>
  );
}
