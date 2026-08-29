import { useEffect } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { CheckCircle2, ChevronRight, Info, Wrench, XCircle } from 'lucide-react';
import type { Message } from '../../types';
import { useDemo } from '../../store/DemoContext';
import { PageHeader } from '../../components/AppShell';
import { Button, Card, EmptyState, SummaryRow } from '../../components/ui';
import { fmtDateTime } from '../../utils/dates';

function MessageIcon({ kind }: { kind: Message['kind'] }) {
  switch (kind) {
    case 'repair_completed':
      return <CheckCircle2 size={22} className="text-green-600" />;
    case 'rejected':
      return <XCircle size={22} className="text-red-600" />;
    case 'defect_reported':
      return <Wrench size={22} className="text-amber-600" />;
    default:
      return <Info size={22} className="text-slate-500" />;
  }
}

export function DriverMessages() {
  const { state } = useDemo();
  const navigate = useNavigate();
  const messages = state.messages.filter((m) => m.role === 'driver');

  return (
    <div className="mx-auto max-w-xl">
      <PageHeader title="Messages" subtitle="Notifications and updates" />
      <div className="space-y-3">
        {messages.length === 0 ? (
          <EmptyState text="No unread messages." />
        ) : (
          messages.map((m) => (
            <Card
              key={m.id}
              onClick={() => navigate(`/driver/messages/${m.id}`)}
              className={`flex items-center gap-3 ${!m.read ? 'border-[var(--brand)] bg-[var(--brand-faint)]' : ''}`}
            >
              <MessageIcon kind={m.kind} />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="truncate font-semibold text-slate-900">{m.title}</span>
                  {!m.read && (
                    <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-red-500" />
                  )}
                </div>
                <div className="truncate text-sm text-slate-500">{m.body}</div>
                <div className="text-xs text-slate-400">{fmtDateTime(m.date)}</div>
              </div>
              <ChevronRight size={18} className="shrink-0 text-slate-300" />
            </Card>
          ))
        )}
      </div>
    </div>
  );
}

export function DriverMessageDetail() {
  const { id } = useParams();
  const { state, notify, truckById } = useDemo();
  const navigate = useNavigate();
  const message = state.messages.find((m) => m.id === id);

  useEffect(() => {
    if (message && !message.read) notify.markRead(message.id);
  }, [message, notify]);

  if (!message) {
    return <EmptyState text="Message not found." />;
  }

  const workOrder = message.workOrderId
    ? state.workOrders.find((w) => w.id === message.workOrderId)
    : undefined;
  const truck = message.truckId ? truckById(message.truckId) : undefined;

  return (
    <div className="mx-auto max-w-xl">
      <PageHeader title={message.title} subtitle={fmtDateTime(message.date)} onBack={() => navigate('/driver/messages')} />
      <Card>
        <p className="text-slate-700">{message.body}</p>
        {message.kind === 'repair_completed' && (
          <span className="mt-3 inline-block rounded-full bg-green-100 px-3 py-1 text-xs font-bold text-green-800">
            COMPLETED
          </span>
        )}
      </Card>

      {workOrder && (
        <Card className="mt-3">
          <h3 className="mb-1 font-bold text-slate-900">Repair details</h3>
          <SummaryRow label="Unit" value={`${truck?.unit ?? ''} — ${truck?.model ?? ''}`} />
          <SummaryRow label="Issue" value={workOrder.issue} valueClass="text-red-600" />
          <SummaryRow label="Work performed" value={workOrder.workPerformed || '—'} />
          <SummaryRow label="Parts used" value={workOrder.partsUsed || '—'} />
          <SummaryRow
            label="Labor time"
            value={workOrder.laborTime ? `${workOrder.laborTime} hours` : '—'}
          />
          {workOrder.completedAt && (
            <SummaryRow label="Completed" value={fmtDateTime(workOrder.completedAt)} />
          )}
          {workOrder.photo && (
            <img
              src={workOrder.photo}
              alt="Repair"
              className="mt-3 h-28 w-44 rounded-xl border border-slate-200 object-cover"
            />
          )}
        </Card>
      )}

      {truck && (
        <Button
          variant="outline"
          className="mt-4 w-full"
          onClick={() => navigate(`/driver/truck/${truck.id}`)}
        >
          View Truck History
        </Button>
      )}
    </div>
  );
}
