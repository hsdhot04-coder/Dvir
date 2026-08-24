import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, CircleAlert } from 'lucide-react';
import { Card, SectionTitle } from '@/components/ui/misc';
import { ConditionPill, TicketStatusPill } from '@/components/StatusPill';
import { ReviewSignoff } from '../tickets/ReviewSignoff';
import { useInspection, useTicket, useVehicle } from '@/hooks/useAppData';
import { itemLabel } from '@/domain/checklist';
import { vehicleLabel } from '@/domain/fleet';
import { formatHHmm, formatIsoDate, formatMillis } from '@/domain/dates';

export default function DvirDetailPage() {
  const { id } = useParams();
  const inspection = useInspection(id);
  const vehicle = useVehicle(inspection?.vehicleId);
  const trailer = useVehicle(inspection?.trailerId);
  const ticket = useTicket(inspection?.ticketId);

  // undefined covers both "still loading" and "no such id"; either way there
  // is nothing to render yet, and a stale deep link just shows an empty screen.
  if (!inspection) return null;

  return (
    <div className="flex flex-col gap-5">
      <header className="flex items-center gap-3 px-1">
        <Link to="/dvirs" aria-label="Back to DVIRs" className="text-[var(--color-ink-2)]">
          <ArrowLeft size={20} aria-hidden />
        </Link>
        <div className="grow">
          <h1 className="text-xl font-bold">
            {inspection.tripType === 'pre-trip' ? 'Pre-trip' : 'Post-trip'} DVIR
          </h1>
          <p className="text-sm text-[var(--color-ink-2)]">
            {formatIsoDate(inspection.date)}
            {inspection.time ? ` · ${formatHHmm(inspection.time)}` : ''}
          </p>
        </div>
        <ConditionPill condition={inspection.condition} />
      </header>

      <Card className="flex flex-col gap-1.5 text-sm">
        <p className="font-medium">
          {vehicleLabel(vehicle)}
          {inspection.trailerId ? ` + ${vehicleLabel(trailer)}` : ''}
        </p>
        {vehicle?.make && (
          <p className="text-[var(--color-ink-2)]">
            {vehicle.year} {vehicle.make} {vehicle.model} {vehicle.plate ? `· ${vehicle.plate}` : ''}
          </p>
        )}
        {inspection.odometer !== undefined && (
          <p className="text-[var(--color-ink-2)]">Odometer: {inspection.odometer.toLocaleString()} mi</p>
        )}
        {inspection.location && <p className="text-[var(--color-ink-2)]">Location: {inspection.location}</p>}
      </Card>

      <section>
        <SectionTitle>Defects</SectionTitle>
        {inspection.defects.length === 0 ? (
          <Card className="flex items-center gap-2 text-sm font-medium text-[var(--color-income)]">
            <CheckCircle2 size={18} aria-hidden /> Condition satisfactory — no defects found
          </Card>
        ) : (
          <Card className="divide-y divide-[var(--color-line)] p-0">
            {inspection.defects.map((d) => (
              <div key={`${d.unit}:${d.itemId}`} className="flex items-start gap-3 px-4 py-3">
                <CircleAlert size={18} className="mt-0.5 shrink-0 text-[var(--color-warn)]" aria-hidden />
                <div className="min-w-0">
                  <p className="text-sm font-medium">
                    {itemLabel(d.itemId)}
                    {d.unit === 'trailer' && (
                      <span className="text-[var(--color-ink-3)]"> · trailer</span>
                    )}
                  </p>
                  {d.note && <p className="text-sm text-[var(--color-ink-2)]">{d.note}</p>}
                </div>
              </div>
            ))}
          </Card>
        )}
      </section>

      {inspection.remarks && (
        <section>
          <SectionTitle>Remarks</SectionTitle>
          <Card className="text-sm text-[var(--color-ink-2)]">{inspection.remarks}</Card>
        </section>
      )}

      {ticket && (
        <section>
          <SectionTitle>Repair ticket</SectionTitle>
          <Link to={`/tickets/${ticket.id}`}>
            <Card className="flex items-center justify-between gap-3">
              <div className="min-w-0 text-sm">
                <p className="font-medium">Ticket for the shop</p>
                {ticket.mechanicSignature && (
                  <p className="text-xs text-[var(--color-ink-2)]">
                    Certified by {ticket.mechanicSignature.name} ·{' '}
                    {formatMillis(ticket.mechanicSignature.signedAt)}
                  </p>
                )}
              </div>
              <TicketStatusPill status={ticket.status} />
            </Card>
          </Link>
        </section>
      )}

      <section>
        <SectionTitle>Signatures</SectionTitle>
        <Card className="flex flex-col gap-2 text-sm">
          <p>
            <span className="font-medium">Driver:</span> {inspection.driverSignature.name}{' '}
            <span className="text-[var(--color-ink-3)]">
              · {formatMillis(inspection.driverSignature.signedAt)}
            </span>
          </p>
          {ticket?.mechanicSignature && (
            <p>
              <span className="font-medium">Mechanic:</span> {ticket.mechanicSignature.name}{' '}
              <span className="text-[var(--color-ink-3)]">
                · {formatMillis(ticket.mechanicSignature.signedAt)}
              </span>
            </p>
          )}
          {ticket?.reviewSignature && (
            <p>
              <span className="font-medium">Driver review:</span> {ticket.reviewSignature.name}{' '}
              <span className="text-[var(--color-ink-3)]">
                · {formatMillis(ticket.reviewSignature.signedAt)}
              </span>
            </p>
          )}
        </Card>
      </section>

      {ticket?.status === 'completed' && <ReviewSignoff ticket={ticket} />}
    </div>
  );
}
