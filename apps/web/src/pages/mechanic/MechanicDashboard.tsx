import { useNavigate } from 'react-router-dom';
import { useDemo } from '../../store/DemoContext';
import { Card, EmptyState, SectionTitle } from '../../components/ui';
import { InspectionCard, TruckCard } from '../../components/cards';

function greeting(): string {
  const h = new Date().getHours();
  if (h < 12) return 'Good Morning';
  if (h < 17) return 'Good Afternoon';
  return 'Good Evening';
}

export function MechanicDashboard() {
  const { state, truckById } = useDemo();
  const navigate = useNavigate();
  const name = state.session?.name ?? 'Mechanic';

  const pending = state.inspections.filter((i) => i.status === 'pending').length;
  const inProgress = state.workOrders.filter((w) => w.status === 'in_progress').length;
  const completed = state.workOrders.filter((w) => w.status === 'completed').length;
  const oosTrucks = state.trucks.filter((t) => t.status === 'out_of_service');
  const recent = state.inspections.filter((i) => i.status !== 'draft').slice(0, 5);

  const stats = [
    { label: 'Pending Reviews', value: pending, cls: 'text-amber-600', to: '/mechanic/inspections' },
    { label: 'In Progress', value: inProgress, cls: 'text-blue-600', to: '/mechanic/workorders' },
    { label: 'Completed', value: completed, cls: 'text-green-600', to: '/mechanic/workorders' },
  ];

  return (
    <div className="mx-auto max-w-xl">
      <h1 className="text-xl font-bold text-slate-900">
        {greeting()}, {name}
      </h1>

      <div className="mt-4 grid grid-cols-3 gap-3">
        {stats.map((s) => (
          <Card key={s.label} onClick={() => navigate(s.to)} className="py-3 text-center">
            <div className={`text-2xl font-extrabold ${s.cls}`}>{s.value}</div>
            <div className="mt-0.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              {s.label}
            </div>
          </Card>
        ))}
      </div>

      {oosTrucks.length > 0 && (
        <>
          <SectionTitle>Out of Service</SectionTitle>
          <div className="space-y-3">
            {oosTrucks.map((t) => (
              <TruckCard key={t.id} truck={t} onClick={() => navigate(`/mechanic/truck/${t.id}`)} />
            ))}
          </div>
        </>
      )}

      <SectionTitle
        action={
          <button
            className="text-sm font-semibold text-[var(--brand)]"
            onClick={() => navigate('/mechanic/inspections')}
          >
            View All
          </button>
        }
      >
        Recent Inspections
      </SectionTitle>
      <div className="space-y-3">
        {recent.length === 0 ? (
          <EmptyState text="No inspections submitted yet." />
        ) : (
          recent.map((insp) => (
            <InspectionCard
              key={insp.id}
              inspection={insp}
              truck={truckById(insp.truckId)}
              showDriver
              onClick={() => navigate(`/mechanic/inspections/${insp.id}`)}
            />
          ))
        )}
      </div>
    </div>
  );
}
