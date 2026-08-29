import { useNavigate } from 'react-router-dom';
import { FLEET_SIZE } from '../../data/seed';
import { useDemo } from '../../store/DemoContext';
import { Card, SectionTitle } from '../../components/ui';
import { TruckCard } from '../../components/cards';

export function ManagerDashboard() {
  const { state } = useDemo();
  const navigate = useNavigate();
  const name = state.session?.name ?? 'Manager';

  const inRepair = state.trucks.filter((t) => t.status === 'in_repair').length;
  const oos = state.trucks.filter((t) => t.status === 'out_of_service');
  const attention = state.trucks.filter(
    (t) => t.status === 'needs_review' || t.status === 'ready_for_release',
  );
  const ready = FLEET_SIZE - inRepair - oos.length - attention.length;

  const stats = [
    { label: 'Total Trucks', value: FLEET_SIZE, cls: 'text-slate-900' },
    { label: 'Ready', value: ready, cls: 'text-green-600' },
    { label: 'In Repair', value: inRepair, cls: 'text-blue-600' },
    { label: 'Out of Service', value: oos.length, cls: 'text-red-600' },
  ];

  // Out-of-service trucks always sort to the top of the fleet list.
  const fleet = [...state.trucks].sort(
    (a, b) =>
      Number(b.status === 'out_of_service') - Number(a.status === 'out_of_service'),
  );

  return (
    <div className="mx-auto max-w-xl">
      <h1 className="text-xl font-bold text-slate-900">Fleet Overview</h1>
      <p className="text-sm text-slate-500">Welcome back, {name} (preview)</p>

      <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {stats.map((s) => (
          <Card key={s.label} className="py-3 text-center">
            <div className={`text-2xl font-extrabold ${s.cls}`}>{s.value}</div>
            <div className="mt-0.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              {s.label}
            </div>
          </Card>
        ))}
      </div>

      {oos.length > 0 && (
        <>
          <SectionTitle>Out of Service Trucks</SectionTitle>
          <div className="space-y-3">
            {oos.map((t) => (
              <TruckCard key={t.id} truck={t} onClick={() => navigate(`/manager/truck/${t.id}`)} />
            ))}
          </div>
        </>
      )}

      <SectionTitle>Fleet ({state.trucks.length} of {FLEET_SIZE} shown in demo)</SectionTitle>
      <div className="space-y-3">
        {fleet.map((t) => (
          <TruckCard key={t.id} truck={t} onClick={() => navigate(`/manager/truck/${t.id}`)} />
        ))}
      </div>
    </div>
  );
}
