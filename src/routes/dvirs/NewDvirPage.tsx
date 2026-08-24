import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CheckCircle2 } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Select, TextArea, TextInput } from '@/components/ui/Field';
import { Card } from '@/components/ui/misc';
import { SignaturePanel } from '@/components/SignaturePanel';
import { ChecklistSection } from './ChecklistSection';
import { defectKey, type MarkedDefect } from './draft';
import { useActiveVehicles, useSettings } from '@/hooks/useAppData';
import { useUiStore } from '@/stores/uiStore';
import * as inspectionsRepo from '@/db/repositories/inspections';
import { DraftValidationError } from '@/db/repositories/inspections';
import { validateDraft, type InspectionDraft } from '@/domain/inspection';
import { itemLabel } from '@/domain/checklist';
import { isPowerUnit, type DefectUnit, type TripType } from '@/domain/types';
import { vehicleLabel } from '@/domain/fleet';
import { nowHHmm, todayIso } from '@/domain/dates';
import { now } from '@/lib/id';
import { cn } from '@/lib/cn';

type Step = 'details' | 'checklist' | 'sign';

/**
 * The New DVIR flow: details → checklist → sign.
 *
 * The checklist defaults every item to OK, so the everyday clean inspection is
 * three taps: pick the truck, "No defects found", sign. The defect path walks
 * the full §396.11-style list instead.
 */
export default function NewDvirPage() {
  const navigate = useNavigate();
  const toast = useUiStore((s) => s.toast);
  const vehicles = useActiveVehicles();
  const settings = useSettings();

  const [step, setStep] = useState<Step>('details');
  const [vehicleId, setVehicleId] = useState('');
  const [trailerId, setTrailerId] = useState('');
  const [tripType, setTripType] = useState<TripType>('pre-trip');
  const [date, setDate] = useState(todayIso());
  const [time, setTime] = useState(nowHHmm());
  const [odometer, setOdometer] = useState('');
  const [location, setLocation] = useState('');
  const [remarks, setRemarks] = useState('');
  const [marked, setMarked] = useState<Map<string, MarkedDefect>>(new Map());
  const [signatureName, setSignatureName] = useState<string | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);

  const powerUnits = useMemo(() => (vehicles ?? []).filter((v) => isPowerUnit(v.kind)), [vehicles]);
  const trailers = useMemo(() => (vehicles ?? []).filter((v) => v.kind === 'trailer'), [vehicles]);
  const vehicle = powerUnits.find((v) => v.id === vehicleId);
  // The settings name is only the prefill; typing in the panel takes over.
  const signerName = signatureName ?? settings?.driverName ?? '';

  if (!vehicles || !settings) return null;

  const toggleDefect = (unit: DefectUnit, itemId: string) => {
    setMarked((prev) => {
      const next = new Map(prev);
      const key = defectKey(unit, itemId);
      if (next.has(key)) next.delete(key);
      else next.set(key, { itemId, unit, note: '' });
      return next;
    });
  };

  const noteDefect = (unit: DefectUnit, itemId: string, note: string) => {
    setMarked((prev) => {
      const next = new Map(prev);
      const key = defectKey(unit, itemId);
      const existing = next.get(key);
      if (existing) next.set(key, { ...existing, note });
      return next;
    });
  };

  const buildDraft = (defects: MarkedDefect[]): InspectionDraft => ({
    vehicleId,
    trailerId: trailerId || undefined,
    tripType,
    date,
    time: time || undefined,
    odometer: odometer.trim() === '' ? undefined : Number(odometer),
    location,
    defects: defects.map((d) => ({ itemId: d.itemId, unit: d.unit, note: d.note || undefined })),
    remarks,
  });

  const defectList = [...marked.values()];

  const goToChecklist = () => {
    // Only the fields entered so far are validated here; the signature comes later.
    const problems = validateDraft(buildDraft([]), 'pending').filter((e) => e.field !== 'signature');
    if (problems.length > 0) {
      setErrors(problems.map((e) => e.message));
      return;
    }
    setErrors([]);
    setStep('checklist');
  };

  /** The quick path: nothing wrong, jump straight to the signature. */
  const noDefects = () => {
    setMarked(new Map());
    setErrors([]);
    setStep('sign');
  };

  const submit = async () => {
    setSubmitting(true);
    try {
      const inspection = await inspectionsRepo.submit(buildDraft(defectList), {
        name: signerName,
        signedAt: now(),
      });
      toast(
        inspection.condition === 'satisfactory'
          ? 'DVIR submitted — no defects.'
          : 'DVIR submitted — a repair ticket was opened for the shop.',
        'success',
      );
      navigate(`/dvirs/${inspection.id}`, { replace: true });
    } catch (err) {
      if (err instanceof DraftValidationError) {
        setErrors(err.errors.map((e) => e.message));
      } else {
        toast('Could not save the inspection. Try again.', 'error');
        console.error(err);
      }
      setSubmitting(false);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <header className="px-1">
        <h1 className="text-xl font-bold">New DVIR</h1>
        <p className="text-sm text-[var(--color-ink-2)]">
          {step === 'details' && 'Which unit are you inspecting?'}
          {step === 'checklist' && 'Walk around. Tap anything that is not right.'}
          {step === 'sign' && 'Review and sign your report.'}
        </p>
      </header>

      {errors.length > 0 && (
        <div className="rounded-xl border border-[var(--color-spend)]/40 bg-[var(--color-spend)]/10 px-3 py-2.5 text-sm text-[var(--color-ink)]">
          {errors.map((e) => (
            <p key={e}>{e}</p>
          ))}
        </div>
      )}

      {step === 'details' && (
        <Card className="flex flex-col gap-4">
          <Select label="Vehicle" value={vehicleId} onChange={(e) => setVehicleId(e.target.value)}>
            <option value="">Choose a vehicle…</option>
            {powerUnits.map((v) => (
              <option key={v.id} value={v.id}>
                {vehicleLabel(v)}
                {v.make ? ` — ${v.make} ${v.model ?? ''}` : ''}
              </option>
            ))}
          </Select>

          <Select
            label="Trailer (if pulling one)"
            value={trailerId}
            onChange={(e) => setTrailerId(e.target.value)}
          >
            <option value="">No trailer</option>
            {trailers.map((t) => (
              <option key={t.id} value={t.id}>
                {vehicleLabel(t)}
              </option>
            ))}
          </Select>

          <div className="flex gap-2">
            {(['pre-trip', 'post-trip'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTripType(t)}
                aria-pressed={tripType === t}
                className={cn(
                  'min-h-[44px] flex-1 rounded-xl border text-sm font-medium transition-colors',
                  tripType === t
                    ? 'border-[var(--color-brand)] bg-[var(--color-brand)]/10 text-[var(--color-brand-ink)]'
                    : 'border-[var(--color-line)] text-[var(--color-ink-2)]',
                )}
              >
                {t === 'pre-trip' ? 'Pre-trip' : 'Post-trip'}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <TextInput label="Date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            <TextInput label="Time" type="time" value={time} onChange={(e) => setTime(e.target.value)} />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <TextInput
              label="Odometer"
              type="number"
              inputMode="numeric"
              min={0}
              placeholder={vehicle?.odometer ? String(vehicle.odometer) : 'miles'}
              value={odometer}
              onChange={(e) => setOdometer(e.target.value)}
            />
            <TextInput
              label="Location"
              placeholder="Terminal, city…"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
            />
          </div>
        </Card>
      )}

      {step === 'checklist' && (
        <>
          <ChecklistSection
            unitKind="power"
            unit="vehicle"
            title={vehicleLabel(vehicle)}
            marked={marked}
            onToggle={toggleDefect}
            onNote={noteDefect}
          />
          {trailerId && (
            <ChecklistSection
              unitKind="trailer"
              unit="trailer"
              title={vehicleLabel(trailers.find((t) => t.id === trailerId))}
              marked={marked}
              onToggle={toggleDefect}
              onNote={noteDefect}
            />
          )}
        </>
      )}

      {step === 'sign' && (
        <>
          <Card className="flex flex-col gap-2 text-sm">
            <p className="font-medium">
              {vehicleLabel(vehicle)}
              {trailerId ? ` + ${vehicleLabel(trailers.find((t) => t.id === trailerId))}` : ''}
            </p>
            <p className="text-[var(--color-ink-2)]">
              {tripType === 'pre-trip' ? 'Pre-trip' : 'Post-trip'} · {date}
              {time ? ` · ${time}` : ''}
              {odometer ? ` · ${odometer} mi` : ''}
            </p>
            {defectList.length === 0 ? (
              <p className="flex items-center gap-2 font-medium text-[var(--color-income)]">
                <CheckCircle2 size={18} aria-hidden /> Condition satisfactory — no defects found
              </p>
            ) : (
              <ul className="flex list-disc flex-col gap-1 pl-5 text-[var(--color-ink)]">
                {defectList.map((d) => (
                  <li key={defectKey(d.unit, d.itemId)}>
                    <span className="font-medium">{itemLabel(d.itemId)}</span>
                    {d.unit === 'trailer' ? ' (trailer)' : ''}
                    {d.note ? ` — ${d.note}` : ''}
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <TextArea
            label="Remarks (optional)"
            placeholder="Anything else the shop should know…"
            value={remarks}
            onChange={(e) => setRemarks(e.target.value)}
          />

          <SignaturePanel
            attestation={
              defectList.length === 0
                ? 'I certify that I inspected this vehicle and found its condition satisfactory.'
                : 'I certify that I inspected this vehicle and reported the defects listed above.'
            }
            name={signerName}
            onChange={setSignatureName}
          />
        </>
      )}

      {/* Sticky actions */}
      <div className="sticky bottom-[calc(4.5rem+env(safe-area-inset-bottom))] flex flex-col gap-2 rounded-2xl bg-[var(--color-surface-2)]/95 py-2 backdrop-blur lg:bottom-4">
        {step === 'details' && (
          <>
            <Button size="lg" onClick={goToChecklist} disabled={!vehicleId}>
              Start walk-around
            </Button>
            <Button size="lg" variant="secondary" onClick={noDefects} disabled={!vehicleId}>
              <CheckCircle2 size={18} aria-hidden /> No defects — condition satisfactory
            </Button>
          </>
        )}
        {step === 'checklist' && (
          <>
            {defectList.length === 0 ? (
              <Button size="lg" onClick={noDefects}>
                <CheckCircle2 size={18} aria-hidden /> No defects — condition satisfactory
              </Button>
            ) : (
              <Button size="lg" onClick={() => setStep('sign')}>
                Continue with {defectList.length} defect{defectList.length === 1 ? '' : 's'}
              </Button>
            )}
            <Button size="lg" variant="ghost" onClick={() => setStep('details')}>
              Back
            </Button>
          </>
        )}
        {step === 'sign' && (
          <>
            <Button size="lg" onClick={submit} disabled={submitting || !signerName.trim()}>
              {submitting ? 'Saving…' : 'Sign & submit DVIR'}
            </Button>
            <Button size="lg" variant="ghost" onClick={() => setStep('checklist')}>
              Back to checklist
            </Button>
          </>
        )}
      </div>
    </div>
  );
}
