import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useDemo } from '../../store/DemoContext';
import { itemStatusLabel } from '../../data/inspection';
import { PageHeader } from '../../components/AppShell';
import {
  Button,
  Card,
  EmptyState,
  InspectionBadge,
  Modal,
  PriorityBadge,
  SummaryRow,
} from '../../components/ui';
import { fmtDateTime } from '../../utils/dates';

export function DvirDetail() {
  const { id } = useParams();
  const { state, truckById, inspect, repair } = useDemo();
  const navigate = useNavigate();
  const [confirmReject, setConfirmReject] = useState(false);

  const inspection = state.inspections.find((i) => i.id === id);
  if (!inspection) return <EmptyState text="Inspection not found." />;
  const truck = truckById(inspection.truckId);
  const defects = inspection.items.filter((i) => i.status === 'defective');
  const mechanicName = state.session?.name ?? 'Mike Mechanic';

  const assign = () => {
    const wo = repair.assignToMe(inspection.id, mechanicName);
    if (wo) navigate(`/mechanic/workorders/${wo.id}`);
    else navigate('/mechanic/workorders');
  };

  return (
    <div className="mx-auto max-w-xl">
      <PageHeader
        title="DVIR Details"
        subtitle={`${truck?.unit} — ${truck?.model}`}
        onBack={() => navigate(-1)}
      />

      <Card>
        <div className="mb-1 flex items-center justify-between">
          <h2 className="font-bold text-slate-900">Inspection Summary</h2>
          <InspectionBadge status={inspection.status} />
        </div>
        <SummaryRow label="Submitted" value={fmtDateTime(inspection.submittedAt)} />
        <SummaryRow label="Driver" value={inspection.driverName} />
        <SummaryRow label="Odometer" value={`${inspection.odometer} miles`} />
        {inspection.items.map((it) => (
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

      {defects.length > 0 && (
        <Card className="mt-3 border-red-200">
          <h3 className="mb-2 font-bold text-red-700">Reported Defects</h3>
          {defects.map((d) => (
            <div key={d.key} className="mb-4 last:mb-0">
              <div className="flex items-center gap-2">
                <span className="font-semibold text-slate-900">{d.label}</span>
                <PriorityBadge priority={d.priority ?? 'medium'} />
              </div>
              <p className="mt-1 text-sm text-slate-600">
                Driver notes: "{d.notes || 'No notes provided.'}"
              </p>
              {d.photo && (
                <img
                  src={d.photo}
                  alt={`${d.label} defect`}
                  className="mt-2 h-32 w-48 rounded-xl border border-slate-200 object-cover"
                />
              )}
            </div>
          ))}
        </Card>
      )}

      {inspection.status === 'pending' && (
        <div className="mt-5 flex gap-3">
          <Button variant="danger" className="flex-1" onClick={() => setConfirmReject(true)}>
            Reject
          </Button>
          <Button className="flex-[2]" onClick={assign}>
            Assign to Me
          </Button>
        </div>
      )}

      {inspection.status === 'in_progress' && inspection.workOrderId && (
        <Button
          className="mt-5 w-full"
          onClick={() => navigate(`/mechanic/workorders/${inspection.workOrderId}`)}
        >
          Open Work Order
        </Button>
      )}

      <Modal open={confirmReject} onClose={() => setConfirmReject(false)} title="Reject this DVIR?">
        <p className="text-sm text-slate-600">
          The driver will be notified and asked to re-inspect the vehicle.
        </p>
        <div className="mt-4 flex gap-3">
          <Button variant="secondary" className="flex-1" onClick={() => setConfirmReject(false)}>
            Cancel
          </Button>
          <Button
            variant="danger"
            className="flex-1"
            onClick={() => {
              inspect.reject(inspection.id);
              navigate('/mechanic/inspections');
            }}
          >
            Reject
          </Button>
        </div>
      </Modal>
    </div>
  );
}
