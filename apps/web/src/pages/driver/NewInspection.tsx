import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CheckCircle2, Wrench } from 'lucide-react';
import type { InspectionItem, ItemStatus, Priority } from '../../types';
import {
  CHOICE_OPTIONS,
  INSPECTION_STEPS,
  OVERALL_OPTIONS,
  itemStatusLabel,
} from '../../data/inspection';
import { useDemo } from '../../store/DemoContext';
import { PageHeader } from '../../components/AppShell';
import { Button, Card, ProgressBar, SummaryRow } from '../../components/ui';
import { PhotoUploader } from '../../components/PhotoUploader';

interface DraftItem {
  status: ItemStatus | null;
  notes: string;
  priority: Priority;
  photo: string | null;
}

const emptyItem = (): DraftItem => ({
  status: null,
  notes: '',
  priority: 'medium',
  photo: null,
});

type Phase = 'steps' | 'review' | 'success';

export function NewInspection() {
  const { state, truckById, inspect } = useDemo();
  const navigate = useNavigate();
  const truck = truckById('t123')!;
  const driverName = state.session?.name ?? 'John Driver';

  const [phase, setPhase] = useState<Phase>('steps');
  const [stepIndex, setStepIndex] = useState(0);
  const [odometer, setOdometer] = useState('');
  const [items, setItems] = useState<Record<string, DraftItem>>(() =>
    Object.fromEntries(
      INSPECTION_STEPS.filter((s) => s.type !== 'odometer').map((s) => [s.key, emptyItem()]),
    ),
  );
  const [error, setError] = useState('');
  const [submittedWithDefects, setSubmittedWithDefects] = useState(false);

  const step = INSPECTION_STEPS[stepIndex];
  const total = INSPECTION_STEPS.length;
  const item = step.type !== 'odometer' ? items[step.key] : null;

  const setItem = (patch: Partial<DraftItem>) => {
    setItems((prev) => ({ ...prev, [step.key]: { ...prev[step.key], ...patch } }));
    setError('');
  };

  const stepValid = (): boolean => {
    if (step.type === 'odometer') return odometer.trim().length > 0;
    const it = items[step.key];
    if (!it.status) return false;
    if (it.status === 'defective' && !it.notes.trim()) return false;
    return true;
  };

  const next = () => {
    if (!stepValid()) {
      setError(
        step.type === 'odometer'
          ? 'Please enter the current odometer reading.'
          : item?.status === 'defective'
            ? 'Please describe the defect before continuing.'
            : 'Please complete all required inspection items.',
      );
      return;
    }
    setError('');
    if (stepIndex < total - 1) setStepIndex(stepIndex + 1);
    else setPhase('review');
  };

  const back = () => {
    setError('');
    if (phase === 'review') {
      setPhase('steps');
      return;
    }
    if (stepIndex > 0) setStepIndex(stepIndex - 1);
    else navigate('/driver');
  };

  const buildItems = (): InspectionItem[] =>
    INSPECTION_STEPS.filter((s) => s.type !== 'odometer').map((s) => {
      const it = items[s.key];
      return {
        key: s.key,
        label: s.title,
        status: (it.status ?? 'na') as ItemStatus,
        notes: it.notes.trim(),
        priority: it.status === 'defective' ? it.priority : undefined,
        photo: it.photo,
      };
    });

  const submit = (draft: boolean) => {
    const built = buildItems();
    const inspection = inspect.submit({
      truckId: truck.id,
      driverName,
      odometer: odometer.trim(),
      items: built,
      draft,
    });
    if (draft) {
      navigate('/driver/inspections');
      return;
    }
    setSubmittedWithDefects(inspection.hasDefects);
    setPhase('success');
  };

  /* ---------- Success screen ---------- */
  if (phase === 'success') {
    return (
      <div className="mx-auto flex max-w-md flex-col items-center px-2 pt-12 text-center">
        <div className="flex h-24 w-24 items-center justify-center rounded-full bg-green-100">
          <CheckCircle2 size={56} className="text-green-600" />
        </div>
        <h1 className="mt-5 text-2xl font-extrabold text-slate-900">
          Inspection Submitted Successfully!
        </h1>
        <p className="mt-2 text-slate-500">
          Your DVIR has been submitted and is now available for mechanic review.
        </p>
        {submittedWithDefects && (
          <Card className="mt-5 w-full border-amber-300 bg-amber-50 text-left">
            <div className="flex items-start gap-3">
              <Wrench size={20} className="mt-0.5 shrink-0 text-amber-700" />
              <div>
                <div className="font-bold text-amber-800">Defect Reported</div>
                <p className="text-sm text-amber-700">
                  Work order created for mechanic review.
                </p>
              </div>
            </div>
          </Card>
        )}
        <Button className="mt-8 w-full" onClick={() => navigate('/driver/inspections')}>
          View My Inspections
        </Button>
      </div>
    );
  }

  /* ---------- Review screen ---------- */
  if (phase === 'review') {
    const built = buildItems();
    return (
      <div className="mx-auto max-w-xl">
        <PageHeader
          title="Review & Submit"
          subtitle={`${truck.unit} — ${truck.model}`}
          onBack={back}
        />
        <div className="mb-1 text-xs font-semibold text-slate-500">
          {total} of {total}
        </div>
        <ProgressBar value={100} />

        <Card className="mt-4">
          <h2 className="mb-1 font-bold text-slate-900">Review your inspection</h2>
          <SummaryRow label="Truck" value={truck.unit} />
          <SummaryRow label="Driver" value={driverName} />
          <SummaryRow label="Odometer" value={`${odometer} miles`} />
          {built.map((it) => (
            <SummaryRow
              key={it.key}
              label={it.label}
              value={itemStatusLabel(it.status)}
              valueClass={
                it.status === 'defective' || it.status === 'out_of_service'
                  ? 'text-red-600 uppercase'
                  : it.status === 'unsatisfactory'
                    ? 'text-amber-600'
                    : 'text-slate-900'
              }
            />
          ))}
        </Card>

        {built.some((it) => it.status === 'defective') && (
          <Card className="mt-3">
            <h3 className="mb-2 text-sm font-bold text-slate-900">Reported defects</h3>
            {built
              .filter((it) => it.status === 'defective')
              .map((it) => (
                <div key={it.key} className="mb-3 last:mb-0">
                  <div className="text-sm font-semibold text-red-600">{it.label}</div>
                  <p className="text-sm text-slate-600">"{it.notes}"</p>
                  {it.photo && (
                    <img
                      src={it.photo}
                      alt={`${it.label} defect`}
                      className="mt-2 h-24 w-36 rounded-lg border border-slate-200 object-cover"
                    />
                  )}
                </div>
              ))}
          </Card>
        )}

        <div className="mt-5 space-y-3">
          <Button className="w-full" onClick={() => submit(false)}>
            Submit Inspection
          </Button>
          <Button variant="secondary" className="w-full" onClick={() => submit(true)}>
            Save as Draft
          </Button>
        </div>
      </div>
    );
  }

  /* ---------- Step screens ---------- */
  const options = step.type === 'overall' ? OVERALL_OPTIONS : CHOICE_OPTIONS;

  return (
    <div className="mx-auto max-w-xl">
      <PageHeader
        title="New DVIR Inspection"
        subtitle={`${truck.unit} — ${truck.model}`}
        onBack={back}
      />
      <div className="mb-1 text-xs font-semibold text-slate-500">
        {stepIndex + 1} of {total}
      </div>
      <ProgressBar value={((stepIndex + 1) / total) * 100} />

      <Card className="mt-4">
        <h2 className="text-lg font-bold text-slate-900">
          {stepIndex + 1}. {step.title}
        </h2>
        <p className="mb-4 text-sm text-slate-500">{step.hint}</p>

        {step.type === 'odometer' ? (
          <div className="flex items-center gap-2">
            <input
              inputMode="numeric"
              value={odometer}
              onChange={(e) => {
                setOdometer(e.target.value);
                setError('');
              }}
              placeholder="125,430"
              className="w-full rounded-xl border border-slate-300 px-4 py-3.5 text-lg font-semibold outline-none focus:border-[var(--brand)] focus:ring-2 focus:ring-[var(--brand-light)]"
              autoFocus
            />
            <span className="text-slate-500">miles</span>
          </div>
        ) : (
          <>
            <div className="space-y-2.5">
              {options.map((opt) => {
                const selected = item?.status === opt.value;
                const danger = opt.value === 'defective' || opt.value === 'out_of_service';
                const warn = opt.value === 'unsatisfactory';
                const base = selected
                  ? danger
                    ? 'border-red-500 bg-red-50 text-red-700'
                    : warn
                      ? 'border-amber-500 bg-amber-50 text-amber-700'
                      : opt.value === 'na'
                        ? 'border-slate-400 bg-slate-100 text-slate-700'
                        : 'border-[var(--brand)] bg-[var(--brand-faint)] text-[var(--brand-dark)]'
                  : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300';
                return (
                  <button
                    key={opt.value}
                    onClick={() => setItem({ status: opt.value })}
                    className={`flex min-h-[54px] w-full items-center justify-between rounded-xl border-2 px-4 text-left text-base font-semibold transition-colors ${base}`}
                  >
                    {opt.label}
                    <span
                      className={`flex h-6 w-6 items-center justify-center rounded-full border-2 ${
                        selected
                          ? danger
                            ? 'border-red-500 bg-red-500 text-white'
                            : warn
                              ? 'border-amber-500 bg-amber-500 text-white'
                              : opt.value === 'na'
                                ? 'border-slate-500 bg-slate-500 text-white'
                                : 'border-[var(--brand)] bg-[var(--brand)] text-white'
                          : 'border-slate-300'
                      }`}
                    >
                      {selected && '✓'}
                    </span>
                  </button>
                );
              })}
            </div>

            {item?.status === 'defective' ? (
              <div className="mt-4 space-y-3 rounded-xl border border-red-200 bg-red-50 p-3">
                <div>
                  <label className="mb-1 block text-sm font-semibold text-red-800">
                    Describe the defect
                  </label>
                  <textarea
                    value={item.notes}
                    onChange={(e) => setItem({ notes: e.target.value })}
                    placeholder="e.g. Low tread on front driver-side tire."
                    rows={2}
                    className="w-full rounded-xl border border-red-200 bg-white px-3.5 py-2.5 text-base outline-none focus:border-red-400"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-sm font-semibold text-red-800">Priority</label>
                  <div className="flex gap-2">
                    {(['low', 'medium', 'high'] as Priority[]).map((p) => (
                      <button
                        key={p}
                        onClick={() => setItem({ priority: p })}
                        className={`flex-1 rounded-xl border-2 py-2 text-sm font-semibold capitalize ${
                          item.priority === p
                            ? 'border-red-500 bg-red-500 text-white'
                            : 'border-red-200 bg-white text-red-700'
                        }`}
                      >
                        {p}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <label className="mb-1 block text-sm font-semibold text-red-800">Photo</label>
                  <PhotoUploader
                    photo={item.photo}
                    onChange={(photo) => setItem({ photo })}
                  />
                </div>
              </div>
            ) : (
              <div className="mt-4">
                <label className="mb-1 block text-sm font-medium text-slate-600">
                  Notes (Optional)
                </label>
                <textarea
                  value={item?.notes ?? ''}
                  onChange={(e) => setItem({ notes: e.target.value })}
                  placeholder="Enter any notes..."
                  rows={2}
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-base outline-none focus:border-[var(--brand)] focus:ring-2 focus:ring-[var(--brand-light)]"
                />
              </div>
            )}
          </>
        )}
      </Card>

      {error && <p className="mt-3 text-sm font-semibold text-red-600">{error}</p>}

      <div className="mt-5 flex gap-3">
        <Button variant="secondary" className="flex-1" onClick={back}>
          Back
        </Button>
        <Button className="flex-[2]" onClick={next}>
          {stepIndex === total - 1 ? 'Review' : 'Next'}
        </Button>
      </div>
    </div>
  );
}
