import { Link } from 'react-router-dom';
import { ClipboardCheck, ClipboardList, TriangleAlert, Wrench } from 'lucide-react';
import { Card, EmptyState, SectionTitle } from '@/components/ui/misc';
import { ConditionPill, VehicleStatusPill } from '@/components/StatusPill';
import { useFleetSummary, useInspections, useVehicles } from '@/hooks/useAppData';
import { vehicleLabel } from '@/domain/fleet';
import { defectSummary } from '@/domain/inspection';
import { formatRelativeDay } from '@/domain/dates';

export default function HomePage() {
  const summary = useFleetSummary();
  const inspections = useInspections(5);
  const vehicles = useVehicles();

  if (!summary || !inspections || !vehicles) return null;
  const vehicleById = new Map(vehicles.map((v) => [v.id, v]));

  return (
    <div className="flex flex-col gap-6">
      <header className="px-1">
        <h1 className="text-xl font-bold">Fleet</h1>
        <p className="text-sm text-[var(--color-ink-2)]">
          {summary.openTickets === 0
            ? 'No open repair tickets.'
            : `${summary.openTickets} open repair ticket${summary.openTickets === 1 ? '' : 's'}.`}
        </p>
      </header>

      {/* Status counts */}
      <div className="grid grid-cols-3 gap-3">
        <Card className="flex flex-col items-center gap-1 py-3">
          <span className="text-2xl font-bold text-[var(--color-income)]">{summary.ok}</span>
          <span className="text-xs text-[var(--color-ink-2)]">In service</span>
        </Card>
        <Card className="flex flex-col items-center gap-1 py-3">
          <span className="text-2xl font-bold text-[var(--color-warn)]">{summary.defectsOpen}</span>
          <span className="text-xs text-[var(--color-ink-2)]">Defects open</span>
        </Card>
        <Card className="flex flex-col items-center gap-1 py-3">
          <span className="text-2xl font-bold text-[var(--color-spend)]">{summary.outOfService}</span>
          <span className="text-xs text-[var(--color-ink-2)]">Out of service</span>
        </Card>
      </div>

      {/* Repairs waiting on the driver's sign-off */}
      {summary.awaitingReview.length > 0 && (
        <section>
          <SectionTitle>Repairs to review</SectionTitle>
          <div className="flex flex-col gap-2">
            {summary.awaitingReview.map((ticket) => (
              <Link key={ticket.id} to={`/tickets/${ticket.id}`}>
                <Card className="flex items-center gap-3">
                  <ClipboardCheck size={20} className="shrink-0 text-[var(--color-brand-ink)]" aria-hidden />
                  <div className="min-w-0 grow">
                    <p className="truncate text-sm font-medium">
                      {vehicleLabel(vehicleById.get(ticket.vehicleId))} — repairs done
                    </p>
                    <p className="truncate text-xs text-[var(--color-ink-2)]">
                      {defectSummary(ticket.defects)} · sign off before the next trip
                    </p>
                  </div>
                </Card>
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* Fleet list */}
      <section>
        <SectionTitle
          action={
            <Link to="/vehicles" className="text-xs font-medium text-[var(--color-brand-ink)]">
              Manage
            </Link>
          }
        >
          Vehicles
        </SectionTitle>
        <Card className="divide-y divide-[var(--color-line)] p-0">
          {summary.statuses.map(({ vehicle, status }) => (
            <div key={vehicle.id} className="flex items-center justify-between gap-3 px-4 py-3">
              <div className="min-w-0">
                <p className="truncate text-sm font-medium">{vehicleLabel(vehicle)}</p>
                {vehicle.make && (
                  <p className="truncate text-xs text-[var(--color-ink-3)]">
                    {vehicle.year} {vehicle.make} {vehicle.model}
                  </p>
                )}
              </div>
              <VehicleStatusPill status={status} />
            </div>
          ))}
          {summary.statuses.length === 0 && (
            <EmptyState
              icon={<TriangleAlert size={28} aria-hidden />}
              title="No vehicles yet"
              body="Add your trucks and trailers to start inspecting."
              action={
                <Link to="/vehicles" className="text-sm font-medium text-[var(--color-brand-ink)] underline">
                  Add a vehicle
                </Link>
              }
            />
          )}
        </Card>
      </section>

      {/* Recent DVIRs */}
      <section>
        <SectionTitle
          action={
            <Link to="/dvirs" className="text-xs font-medium text-[var(--color-brand-ink)]">
              See all
            </Link>
          }
        >
          Recent DVIRs
        </SectionTitle>
        {inspections.length === 0 ? (
          <Card>
            <EmptyState
              icon={<ClipboardList size={28} aria-hidden />}
              title="No inspections yet"
              body="Tap + to fill out your first DVIR."
            />
          </Card>
        ) : (
          <div className="flex flex-col gap-2">
            {inspections.map((inspection) => (
              <Link key={inspection.id} to={`/dvirs/${inspection.id}`}>
                <Card className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">
                      {vehicleLabel(vehicleById.get(inspection.vehicleId))} ·{' '}
                      {inspection.tripType === 'pre-trip' ? 'Pre-trip' : 'Post-trip'}
                    </p>
                    <p className="truncate text-xs text-[var(--color-ink-2)]">
                      {formatRelativeDay(inspection.date)} · {defectSummary(inspection.defects)}
                    </p>
                  </div>
                  <ConditionPill condition={inspection.condition} />
                </Card>
              </Link>
            ))}
          </div>
        )}
      </section>

      {/* Shop shortcut */}
      <Link to="/tickets">
        <Card className="flex items-center gap-3">
          <Wrench size={20} className="shrink-0 text-[var(--color-ink-2)]" aria-hidden />
          <p className="text-sm font-medium">
            Mechanic shop — {summary.openTickets} open ticket{summary.openTickets === 1 ? '' : 's'}
          </p>
        </Card>
      </Link>
    </div>
  );
}
