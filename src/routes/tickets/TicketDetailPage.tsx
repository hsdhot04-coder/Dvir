import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, TriangleAlert } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Card, SectionTitle } from '@/components/ui/misc';
import { TicketStatusPill } from '@/components/StatusPill';
import { SignaturePanel } from '@/components/SignaturePanel';
import { DefectResolutionRow } from './DefectResolutionRow';
import { ReviewSignoff } from './ReviewSignoff';
import { useInspection, useSettings, useTicket, useVehicle } from '@/hooks/useAppData';
import { useUiStore } from '@/stores/uiStore';
import * as ticketsRepo from '@/db/repositories/tickets';
import { canCertify } from '@/domain/tickets';
import { vehicleLabel } from '@/domain/fleet';
import { formatIsoDate, formatMillis } from '@/domain/dates';
import { now } from '@/lib/id';
import { cn } from '@/lib/cn';

export default function TicketDetailPage() {
  const { id } = useParams();
  const ticket = useTicket(id);
  const vehicle = useVehicle(ticket?.vehicleId);
  const trailer = useVehicle(ticket?.trailerId);
  const inspection = useInspection(ticket?.inspectionId);
  const settings = useSettings();
  const toast = useUiStore((s) => s.toast);

  const [name, setName] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (!ticket || !settings) return null;

  const editable = ticket.status === 'open';
  const check = canCertify(ticket);
  const signerName = name ?? settings.mechanicName ?? '';

  const toggleOutOfService = async () => {
    try {
      await ticketsRepo.setOutOfService(ticket.id, !ticket.outOfService);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not update the ticket.', 'error');
    }
  };

  const certifyTicket = async () => {
    setBusy(true);
    try {
      await ticketsRepo.certify(ticket.id, { name: signerName, signedAt: now() });
      toast('Repairs certified — waiting on the driver’s review.', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not certify.', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <header className="flex items-center gap-3 px-1">
        <Link to="/tickets" aria-label="Back to tickets" className="text-[var(--color-ink-2)]">
          <ArrowLeft size={20} aria-hidden />
        </Link>
        <div className="grow">
          <h1 className="text-xl font-bold">
            {vehicleLabel(vehicle)}
            {ticket.trailerId ? ` + ${vehicleLabel(trailer)}` : ''}
          </h1>
          <p className="text-sm text-[var(--color-ink-2)]">Opened {formatMillis(ticket.openedAt)}</p>
        </div>
        <TicketStatusPill status={ticket.status} />
      </header>

      {inspection && (
        <Link to={`/dvirs/${inspection.id}`}>
          <Card className="flex items-center justify-between gap-3 text-sm">
            <p>
              From the {inspection.tripType === 'pre-trip' ? 'pre-trip' : 'post-trip'} DVIR on{' '}
              {formatIsoDate(inspection.date)} by {inspection.driverSignature.name}
            </p>
            <span className="shrink-0 text-xs font-medium text-[var(--color-brand-ink)]">View</span>
          </Card>
        </Link>
      )}

      {/* Out of service — the shop's severity call */}
      {editable && (
        <button
          type="button"
          onClick={toggleOutOfService}
          aria-pressed={ticket.outOfService}
          className={cn(
            'flex min-h-[52px] items-center gap-3 rounded-2xl border px-4 text-left text-sm font-medium transition-colors',
            ticket.outOfService
              ? 'border-[var(--color-spend)] bg-[var(--color-spend)]/10 text-[var(--color-spend)]'
              : 'border-[var(--color-line)] text-[var(--color-ink-2)]',
          )}
        >
          <TriangleAlert size={20} aria-hidden />
          {ticket.outOfService
            ? 'Vehicle is OUT OF SERVICE — tap to release'
            : 'Tag the vehicle out of service'}
        </button>
      )}

      <section>
        <SectionTitle>Defects ({ticket.defects.length})</SectionTitle>
        <Card className="divide-y divide-[var(--color-line)] p-0">
          {ticket.defects.map((defect) => (
            <DefectResolutionRow
              key={`${defect.unit}:${defect.itemId}`}
              defect={defect}
              editable={editable}
              onResolve={(resolution, note) => {
                void ticketsRepo
                  .resolveDefect(ticket.id, defect.itemId, defect.unit, resolution, note)
                  .catch((err: unknown) => {
                    toast(err instanceof Error ? err.message : 'Could not save.', 'error');
                  });
              }}
            />
          ))}
        </Card>
      </section>

      {editable && (
        <>
          <SignaturePanel
            attestation="I certify that the defects above have been repaired, or that repairs are not needed, and the vehicle is safe to operate."
            name={signerName}
            onChange={setName}
            label="Mechanic — sign with your full name"
          />
          <Button
            size="lg"
            onClick={certifyTicket}
            disabled={busy || !check.ok || !signerName.trim()}
          >
            {busy ? 'Saving…' : 'Certify & complete ticket'}
          </Button>
          {!check.ok && check.missing.length > 0 && (
            <p className="px-1 text-center text-xs text-[var(--color-ink-3)]">
              Mark every defect repaired or not-needed to certify.
            </p>
          )}
        </>
      )}

      {!editable && (
        <section>
          <SectionTitle>Signatures</SectionTitle>
          <Card className="flex flex-col gap-2 text-sm">
            {ticket.mechanicSignature && (
              <p>
                <span className="font-medium">Mechanic:</span> {ticket.mechanicSignature.name}{' '}
                <span className="text-[var(--color-ink-3)]">
                  · {formatMillis(ticket.mechanicSignature.signedAt)}
                </span>
              </p>
            )}
            {ticket.reviewSignature ? (
              <p>
                <span className="font-medium">Driver review:</span> {ticket.reviewSignature.name}{' '}
                <span className="text-[var(--color-ink-3)]">
                  · {formatMillis(ticket.reviewSignature.signedAt)}
                </span>
              </p>
            ) : (
              <p className="text-[var(--color-ink-2)]">Waiting on the driver&rsquo;s review.</p>
            )}
          </Card>
        </section>
      )}

      {ticket.status === 'completed' && <ReviewSignoff ticket={ticket} />}
    </div>
  );
}
