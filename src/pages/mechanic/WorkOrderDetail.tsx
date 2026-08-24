import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { CheckCircle2 } from 'lucide-react';
import { useDemo } from '../../store/DemoContext';
import { PageHeader } from '../../components/AppShell';
import {
  Button,
  Card,
  EmptyState,
  PriorityBadge,
  SummaryRow,
  WorkOrderBadge,
} from '../../components/ui';
import { PhotoUploader } from '../../components/PhotoUploader';
import { fmtDateTime } from '../../utils/dates';

type Phase = 'details' | 'complete' | 'success';

export function WorkOrderDetail() {
  const { id } = useParams();
  const { state, truckById, repair } = useDemo();
  const navigate = useNavigate();

  const workOrder = state.workOrders.find((w) => w.id === id);
  const [phase, setPhase] = useState<Phase>('details');
  const [workPerformed, setWorkPerformed] = useState(workOrder?.workPerformed ?? '');
  const [partsUsed, setPartsUsed] = useState(workOrder?.partsUsed ?? '');
  const [laborTime, setLaborTime] = useState(workOrder?.laborTime ?? '');
  const [photo, setPhoto] = useState<string | null>(workOrder?.photo ?? null);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');

  if (!workOrder) return <EmptyState text="Work order not found." />;
  const truck = truckById(workOrder.truckId);
  const fields = { workPerformed, partsUsed, laborTime, photo };

  /* ---------- Success ---------- */
  if (phase === 'success') {
    return (
      <div className="mx-auto flex max-w-md flex-col items-center px-2 pt-12 text-center">
        <div className="flex h-24 w-24 items-center justify-center rounded-full bg-blue-100">
          <CheckCircle2 size={56} className="text-blue-600" />
        </div>
        <h1 className="mt-5 text-2xl font-extrabold text-slate-900">
          Work Order Completed Successfully!
        </h1>
        <p className="mt-2 text-slate-500">The driver has been notified.</p>
        <p className="text-slate-500">The unit is ready for manager review/release.</p>
        <Button className="mt-8 w-full" onClick={() => navigate('/mechanic')}>
          Back to Dashboard
        </Button>
      </div>
    );
  }

  /* ---------- Completion screen ---------- */
  if (phase === 'complete') {
    return (
      <div className="mx-auto max-w-xl">
        <PageHeader
          title="Complete Work Order"
          subtitle={`${truck?.unit} — ${truck?.model}`}
          onBack={() => setPhase('details')}
        />
        <Card className="space-y-4">
          <div>
            <label className="mb-1 block text-sm font-semibold text-slate-700">
              Add Photos (Optional)
            </label>
            <PhotoUploader photo={photo} onChange={setPhoto} label="Add Photo" />
          </div>
          <div>
            <label className="mb-1 block text-sm font-semibold text-slate-700">Work Summary</label>
            <textarea
              value={workPerformed}
              onChange={(e) => {
                setWorkPerformed(e.target.value);
                setError('');
              }}
              rows={3}
              placeholder="e.g. Replaced front driver side tire with new tire. Checked all other tires — OK."
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-base outline-none focus:border-[var(--brand)] focus:ring-2 focus:ring-[var(--brand-light)]"
            />
          </div>
          <div>
            <label className="mb-1 block text-sm font-semibold text-slate-700">Parts Used</label>
            <input
              value={partsUsed}
              onChange={(e) => setPartsUsed(e.target.value)}
              placeholder="e.g. 1 x 295/75R22.5 Tire"
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-base outline-none focus:border-[var(--brand)] focus:ring-2 focus:ring-[var(--brand-light)]"
            />
          </div>
          <div>
            <label className="mb-1 block text-sm font-semibold text-slate-700">
              Total Labor Time
            </label>
            <div className="flex items-center gap-2">
              <input
                value={laborTime}
                onChange={(e) => setLaborTime(e.target.value)}
                inputMode="decimal"
                placeholder="1.5"
                className="w-28 rounded-xl border border-slate-300 px-3.5 py-2.5 text-base outline-none focus:border-[var(--brand)] focus:ring-2 focus:ring-[var(--brand-light)]"
              />
              <span className="text-slate-500">hours</span>
            </div>
          </div>
        </Card>

        {error && <p className="mt-3 text-sm font-semibold text-red-600">{error}</p>}

        <Button
          className="mt-5 w-full"
          onClick={() => {
            if (!workPerformed.trim()) {
              setError('Please enter a work summary before submitting.');
              return;
            }
            repair.complete(workOrder.id, fields);
            setPhase('success');
          }}
        >
          Complete & Submit
        </Button>
      </div>
    );
  }

  /* ---------- Details ---------- */
  const completed = workOrder.status === 'completed';

  return (
    <div className="mx-auto max-w-xl">
      <PageHeader
        title="Work Order"
        subtitle={`${truck?.unit} — ${truck?.model}`}
        onBack={() => navigate(-1)}
      />

      <Card>
        <div className="mb-1 flex items-center justify-between">
          <h2 className="font-bold text-slate-900">Issue</h2>
          <WorkOrderBadge status={workOrder.status} />
        </div>
        <div className="font-semibold text-red-600">{workOrder.issue}</div>
        <p className="mt-1 text-sm text-slate-600">{workOrder.description}</p>
        <div className="mt-3">
          <SummaryRow label="Priority" value={<PriorityBadge priority={workOrder.priority} />} />
          <SummaryRow label="Created" value={fmtDateTime(workOrder.createdAt)} />
          {workOrder.assignedTo && (
            <SummaryRow label="Assigned to" value={workOrder.assignedTo} />
          )}
          {workOrder.completedAt && (
            <SummaryRow label="Completed" value={fmtDateTime(workOrder.completedAt)} />
          )}
        </div>
      </Card>

      {completed ? (
        <Card className="mt-3">
          <h3 className="mb-1 font-bold text-slate-900">Repair record</h3>
          <SummaryRow label="Work performed" value={workOrder.workPerformed || '—'} />
          <SummaryRow label="Parts used" value={workOrder.partsUsed || '—'} />
          <SummaryRow
            label="Labor time"
            value={workOrder.laborTime ? `${workOrder.laborTime} hours` : '—'}
          />
          {workOrder.photo && (
            <img
              src={workOrder.photo}
              alt="Repair"
              className="mt-3 h-28 w-44 rounded-xl border border-slate-200 object-cover"
            />
          )}
        </Card>
      ) : (
        <>
          <Card className="mt-3 space-y-4">
            <div>
              <label className="mb-1 block text-sm font-semibold text-slate-700">
                Work Performed
              </label>
              <textarea
                value={workPerformed}
                onChange={(e) => setWorkPerformed(e.target.value)}
                rows={3}
                placeholder="Describe the repair work..."
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-base outline-none focus:border-[var(--brand)] focus:ring-2 focus:ring-[var(--brand-light)]"
              />
            </div>
            <div>
              <label className="mb-1 block text-sm font-semibold text-slate-700">Parts Used</label>
              <input
                value={partsUsed}
                onChange={(e) => setPartsUsed(e.target.value)}
                placeholder="e.g. 1 x 295/75R22.5 Tire"
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-base outline-none focus:border-[var(--brand)] focus:ring-2 focus:ring-[var(--brand-light)]"
              />
            </div>
            <div>
              <label className="mb-1 block text-sm font-semibold text-slate-700">Labor Time</label>
              <div className="flex items-center gap-2">
                <input
                  value={laborTime}
                  onChange={(e) => setLaborTime(e.target.value)}
                  inputMode="decimal"
                  placeholder="1.5"
                  className="w-28 rounded-xl border border-slate-300 px-3.5 py-2.5 text-base outline-none focus:border-[var(--brand)] focus:ring-2 focus:ring-[var(--brand-light)]"
                />
                <span className="text-slate-500">hours</span>
              </div>
            </div>
          </Card>

          <div className="mt-5 flex gap-3">
            <Button
              variant="secondary"
              className="flex-1"
              onClick={() => {
                repair.save(workOrder.id, fields);
                setSaved(true);
                setTimeout(() => setSaved(false), 1500);
              }}
            >
              {saved ? 'Saved ✓' : 'Save'}
            </Button>
            <Button className="flex-[2]" onClick={() => setPhase('complete')}>
              Complete Work Order
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
