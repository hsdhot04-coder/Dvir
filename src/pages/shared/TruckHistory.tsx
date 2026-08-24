import { useNavigate, useParams } from 'react-router-dom';
import type { Role } from '../../types';
import { useDemo } from '../../store/DemoContext';
import { PageHeader } from '../../components/AppShell';
import { Card, EmptyState, SectionTitle, SummaryRow, TruckBadge } from '../../components/ui';
import { Timeline } from '../../components/Timeline';
import { fmtDate } from '../../utils/dates';

export function TruckHistoryPage({ role }: { role: Role }) {
  const { id } = useParams();
  const { state, truckById } = useDemo();
  const navigate = useNavigate();
  const truck = id ? truckById(id) : undefined;

  if (!truck) return <EmptyState text="Truck not found." />;
  const events = state.events.filter((e) => e.truckId === truck.id);

  return (
    <div className="mx-auto max-w-xl">
      <PageHeader
        title="Truck History"
        subtitle={`${truck.unit} — ${truck.model}`}
        onBack={() => navigate(`/${role}`)}
      />

      <Card className="flex items-center justify-between">
        <div>
          <div className="font-bold text-slate-900">{truck.unit}</div>
          <div className="text-sm text-slate-500">{truck.model}</div>
        </div>
        <TruckBadge status={truck.status} />
      </Card>

      <SectionTitle>Activity Timeline</SectionTitle>
      <Card>
        {events.length === 0 ? (
          <p className="text-sm text-slate-500">No recorded activity yet.</p>
        ) : (
          <Timeline events={events} />
        )}
      </Card>

      <SectionTitle>Maintenance History</SectionTitle>
      <Card>
        <SummaryRow label="Last Oil Change" value={fmtDate(truck.maintenance.lastOilChange)} />
        <SummaryRow
          label="Last Tire Replacement"
          value={fmtDate(truck.maintenance.lastTireReplacement)}
        />
        <SummaryRow
          label="Last Major Repair"
          value={fmtDate(truck.maintenance.lastMajorRepair)}
        />
      </Card>
    </div>
  );
}
