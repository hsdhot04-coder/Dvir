import { Link } from 'react-router-dom';
import { ClipboardList } from 'lucide-react';
import { Badge, Card, EmptyState } from '@/components/ui/misc';
import { ConditionPill } from '@/components/StatusPill';
import { useInspections, useOpenTickets, useTicketHistory, useVehicles } from '@/hooks/useAppData';
import { vehicleLabel } from '@/domain/fleet';
import { defectSummary } from '@/domain/inspection';
import { formatHHmm, formatRelativeDay } from '@/domain/dates';
import { Button } from '@/components/ui/Button';

export default function DvirListPage() {
  const inspections = useInspections(200);
  const vehicles = useVehicles();
  const openTickets = useOpenTickets();
  const historyTickets = useTicketHistory();

  if (!inspections || !vehicles || !openTickets || !historyTickets) return null;

  const vehicleById = new Map(vehicles.map((v) => [v.id, v]));
  const ticketById = new Map([...openTickets, ...historyTickets].map((t) => [t.id, t]));

  return (
    <div className="flex flex-col gap-4">
      <header className="flex items-center justify-between px-1">
        <div>
          <h1 className="text-xl font-bold">DVIRs</h1>
          <p className="text-sm text-[var(--color-ink-2)]">Driver vehicle inspection reports</p>
        </div>
        <Link to="/dvirs/new">
          <Button size="sm">New DVIR</Button>
        </Link>
      </header>

      {inspections.length === 0 ? (
        <Card>
          <EmptyState
            icon={<ClipboardList size={28} aria-hidden />}
            title="No inspections yet"
            body="Fill out a DVIR before and after each trip. Reports with defects open a ticket for the shop automatically."
            action={
              <Link to="/dvirs/new">
                <Button>Start an inspection</Button>
              </Link>
            }
          />
        </Card>
      ) : (
        <div className="flex flex-col gap-2">
          {inspections.map((inspection) => {
            const ticket = inspection.ticketId ? ticketById.get(inspection.ticketId) : undefined;
            return (
              <Link key={inspection.id} to={`/dvirs/${inspection.id}`}>
                <Card className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between gap-3">
                    <p className="truncate text-sm font-medium">
                      {vehicleLabel(vehicleById.get(inspection.vehicleId))}
                      {inspection.trailerId
                        ? ` + ${vehicleById.get(inspection.trailerId)?.unitNumber ?? 'trailer'}`
                        : ''}
                    </p>
                    <ConditionPill condition={inspection.condition} />
                  </div>
                  <p className="truncate text-xs text-[var(--color-ink-2)]">
                    {formatRelativeDay(inspection.date)}
                    {inspection.time ? ` ${formatHHmm(inspection.time)}` : ''} ·{' '}
                    {inspection.tripType === 'pre-trip' ? 'Pre-trip' : 'Post-trip'} ·{' '}
                    {defectSummary(inspection.defects)}
                  </p>
                  {ticket && (
                    <div>
                      {ticket.status === 'open' && <Badge tone="warn">Ticket open</Badge>}
                      {ticket.status === 'completed' && (
                        <Badge tone="brand">Repaired — review needed</Badge>
                      )}
                      {ticket.status === 'closed' && <Badge tone="good">Ticket closed</Badge>}
                    </div>
                  )}
                </Card>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
