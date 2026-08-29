import { useNavigate, useParams } from 'react-router-dom';
import { CheckCircle2, ChevronRight, Megaphone } from 'lucide-react';
import type { Role } from '../../types';
import { ANNOUNCEMENTS } from '../../data/seed';
import { useDemo } from '../../store/DemoContext';
import { PageHeader } from '../../components/AppShell';
import { Button, Card } from '../../components/ui';
import { fmtDate } from '../../utils/dates';

export function UpdatesPage({ role }: { role: Role }) {
  const { state } = useDemo();
  const navigate = useNavigate();

  return (
    <div className="mx-auto max-w-xl">
      <PageHeader
        title="Company Updates"
        subtitle="Policies and announcements"
        onBack={() => navigate(`/${role}/more`)}
      />
      <div className="space-y-3">
        {ANNOUNCEMENTS.map((a) => {
          const acked = state.acknowledged.includes(a.id);
          return (
            <Card
              key={a.id}
              onClick={() => navigate(`/${role}/updates/${a.id}`)}
              className="flex items-center gap-3"
            >
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[var(--brand-light)] text-[var(--brand-dark)]">
                <Megaphone size={20} />
              </div>
              <div className="min-w-0 flex-1">
                <div className="font-semibold text-slate-900">{a.title}</div>
                <div className="text-sm text-slate-500">{fmtDate(a.date)}</div>
              </div>
              {acked && <CheckCircle2 size={20} className="shrink-0 text-green-600" />}
              <ChevronRight size={18} className="shrink-0 text-slate-300" />
            </Card>
          );
        })}
      </div>
    </div>
  );
}

export function UpdateDetail({ role }: { role: Role }) {
  const { id } = useParams();
  const { state, policy } = useDemo();
  const navigate = useNavigate();
  const announcement = ANNOUNCEMENTS.find((a) => a.id === id);
  if (!announcement) return null;
  const acked = state.acknowledged.includes(announcement.id);

  return (
    <div className="mx-auto max-w-xl">
      <PageHeader
        title={announcement.title}
        subtitle={fmtDate(announcement.date)}
        onBack={() => navigate(`/${role}/updates`)}
      />
      <Card>
        <p className="text-slate-700">{announcement.body}</p>
      </Card>
      {acked ? (
        <div className="mt-4 flex items-center justify-center gap-2 rounded-xl bg-green-50 py-3 font-semibold text-green-700">
          <CheckCircle2 size={20} /> Acknowledged
        </div>
      ) : (
        <Button className="mt-4 w-full" onClick={() => policy.acknowledge(announcement.id)}>
          I Have Read This
        </Button>
      )}
    </div>
  );
}
