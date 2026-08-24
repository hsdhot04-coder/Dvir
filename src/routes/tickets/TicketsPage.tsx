import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Wrench } from 'lucide-react';
import { Badge, Card, EmptyState } from '@/components/ui/misc';
import { TicketStatusPill } from '@/components/StatusPill';
import { useOpenTickets, useTicketHistory, useVehicles } from '@/hooks/useAppData';
import { vehicleLabel } from '@/domain/fleet';
import { defectSummary } from '@/domain/inspection';
import { formatMillis } from '@/domain/dates';
import { cn } from '@/lib/cn';
import type { Ticket, Vehicle } from '@/domain/types';

export default function TicketsPage() {
  const [tab, setTab] = useState<'open' | 'history'>('open');
  const open = useOpenTickets();
  const history = useTicketHistory();
  const vehicles = useVehicles();

  if (!open || !history || !vehicles) return null;
  const vehicleById = new Map(vehicles.map((v) => [v.id, v]));
  const rows = tab === 'open' ? open : history;

  return (
    <div className="flex flex-col gap-4">
      <header className="px-1">
        <h1 className="text-xl font-bold">Repair tickets</h1>
        <p className="text-sm text-[var(--color-ink-2)]">The shop&rsquo;s work queue</p>
      </header>

      <div className="flex gap-2">
        {(['open', 'history'] as const).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setTab(t)}
            aria-pressed={tab === t}
            className={cn(
              'min-h-[40px] flex-1 rounded-xl border text-sm font-medium transition-colors',
              tab === t
                ? 'border-[var(--color-brand)] bg-[var(--color-brand)]/10 text-[var(--color-brand-ink)]'
                : 'border-[var(--color-line)] text-[var(--color-ink-2)]',
            )}
          >
            {t === 'open' ? `Open (${open.length})` : `History (${history.length})`}
          </button>
        ))}
      </div>

      {rows.length === 0 ? (
        <Card>
          <EmptyState
            icon={<Wrench size={28} aria-hidden />}
            title={tab === 'open' ? 'No open tickets' : 'No finished tickets yet'}
            body={
              tab === 'open'
                ? 'When a driver reports defects on a DVIR, the ticket lands here.'
                : 'Certified and closed tickets will show up here.'
            }
          />
        </Card>
      ) : (
        <div className="flex flex-col gap-2">
          {rows.map((ticket) => (
            <TicketRow key={ticket.id} ticket={ticket} vehicleById={vehicleById} />
          ))}
        </div>
      )}
    </div>
  );
}

function TicketRow({ ticket, vehicleById }: { ticket: Ticket; vehicleById: Map<string, Vehicle> }) {
  return (
    <Link to={`/tickets/${ticket.id}`}>
      <Card className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between gap-3">
          <p className="truncate text-sm font-medium">
            {vehicleLabel(vehicleById.get(ticket.vehicleId))}
            {ticket.trailerId ? ` + ${vehicleById.get(ticket.trailerId)?.unitNumber ?? 'trailer'}` : ''}
          </p>
          <div className="flex shrink-0 items-center gap-1.5">
            {ticket.outOfService && ticket.status === 'open' && (
              <Badge tone="danger">Out of service</Badge>
            )}
            <TicketStatusPill status={ticket.status} />
          </div>
        </div>
        <p className="truncate text-xs text-[var(--color-ink-2)]">{defectSummary(ticket.defects)}</p>
        <p className="text-xs text-[var(--color-ink-3)]">
          Opened {formatMillis(ticket.openedAt)}
          {ticket.completedAt ? ` · certified ${formatMillis(ticket.completedAt)}` : ''}
        </p>
      </Card>
    </Link>
  );
}
