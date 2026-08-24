import { useNavigate } from 'react-router-dom';
import {
  ChevronRight,
  History,
  MessageSquare,
  PlaySquare,
  Plus,
  Truck as TruckIcon,
  User,
} from 'lucide-react';
import { useDemo } from '../../store/DemoContext';
import { Button, Card, EmptyState, SectionTitle, TruckBadge } from '../../components/ui';
import { InspectionCard } from '../../components/cards';

function greeting(): string {
  const h = new Date().getHours();
  if (h < 12) return 'Good Morning';
  if (h < 17) return 'Good Afternoon';
  return 'Good Evening';
}

export function DriverHome() {
  const { state, truckById } = useDemo();
  const navigate = useNavigate();
  const name = state.session?.name ?? 'Driver';
  const truck = truckById('t123')!;
  const myInspections = state.inspections
    .filter((i) => i.truckId === truck.id)
    .slice(0, 3);
  const unread = state.messages.filter((m) => m.role === 'driver' && !m.read).length;

  const quickLinks = [
    { label: 'Inspection History', icon: History, to: '/driver/inspections' },
    { label: 'Training Videos', icon: PlaySquare, to: '/driver/training' },
    { label: 'Messages', icon: MessageSquare, to: '/driver/messages', badge: unread },
    { label: 'Profile', icon: User, to: '/driver/more' },
  ];

  return (
    <div className="mx-auto max-w-xl">
      <h1 className="text-xl font-bold text-slate-900">
        {greeting()}, {name}
      </h1>

      <Card className="mt-4 flex items-center gap-3" onClick={() => navigate(`/driver/truck/${truck.id}`)}>
        <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-[var(--brand-light)] text-[var(--brand-dark)]">
          <TruckIcon size={24} />
        </div>
        <div className="flex-1">
          <div className="font-bold text-slate-900">{truck.unit}</div>
          <div className="text-sm text-slate-500">{truck.model}</div>
        </div>
        {truck.status === 'ready' ? (
          <span className="rounded-full bg-green-100 px-2.5 py-1 text-xs font-semibold text-green-800">
            Ready for Inspection
          </span>
        ) : (
          <TruckBadge status={truck.status} />
        )}
        <ChevronRight size={18} className="text-slate-300" />
      </Card>

      <Button
        className="mt-4 w-full text-lg"
        style={{ minHeight: 60 }}
        onClick={() => navigate('/driver/inspect')}
      >
        <Plus size={22} /> New DVIR Inspection
      </Button>

      <SectionTitle
        action={
          <button
            className="text-sm font-semibold text-[var(--brand)]"
            onClick={() => navigate('/driver/inspections')}
          >
            View All
          </button>
        }
      >
        My Inspections
      </SectionTitle>
      <div className="space-y-3">
        {myInspections.length === 0 ? (
          <EmptyState text="No DVIR inspections yet. Start your first walk-around above." />
        ) : (
          myInspections.map((insp) => (
            <InspectionCard key={insp.id} inspection={insp} truck={truck} />
          ))
        )}
      </div>

      <SectionTitle>Quick Access</SectionTitle>
      <div className="grid grid-cols-2 gap-3">
        {quickLinks.map(({ label, icon: Icon, to, badge }) => (
          <Card key={label} onClick={() => navigate(to)} className="flex items-center gap-3">
            <span className="relative text-[var(--brand-dark)]">
              <Icon size={22} />
              {badge ? (
                <span className="absolute -right-2 -top-1.5 flex h-4.5 min-w-4.5 items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-bold text-white">
                  {badge}
                </span>
              ) : null}
            </span>
            <span className="text-sm font-semibold text-slate-800">{label}</span>
          </Card>
        ))}
      </div>
    </div>
  );
}
