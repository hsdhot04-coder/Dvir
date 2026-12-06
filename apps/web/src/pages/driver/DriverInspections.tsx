import { useNavigate } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { useDemo } from '../../store/DemoContext';
import { PageHeader } from '../../components/AppShell';
import { Button, EmptyState } from '../../components/ui';
import { InspectionCard } from '../../components/cards';

export function DriverInspections() {
  const { state, truckById } = useDemo();
  const navigate = useNavigate();
  const driverName = state.session?.name ?? '';
  const mine = state.inspections.filter(
    (i) => i.truckId === 't123' || i.driverName === driverName,
  );

  return (
    <div className="mx-auto max-w-xl">
      <PageHeader title="My Inspections" subtitle="Daily vehicle inspection reports" />
      <Button className="mb-4 w-full" onClick={() => navigate('/driver/inspect')}>
        <Plus size={20} /> New DVIR Inspection
      </Button>
      <div className="space-y-3">
        {mine.length === 0 ? (
          <EmptyState text="No DVIR inspections yet." />
        ) : (
          mine.map((insp) => (
            <InspectionCard key={insp.id} inspection={insp} truck={truckById(insp.truckId)} />
          ))
        )}
      </div>
    </div>
  );
}
