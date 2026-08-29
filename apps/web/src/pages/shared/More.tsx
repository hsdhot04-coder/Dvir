import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  BarChart3,
  ChevronRight,
  History,
  Sparkles,
  LogOut,
  Megaphone,
  RotateCcw,
  User,
} from 'lucide-react';
import type { Role } from '../../types';
import { branding } from '../../config/branding';
import { useDemo } from '../../store/DemoContext';
import { PageHeader } from '../../components/AppShell';
import { Button, Card, Modal, SectionTitle } from '../../components/ui';

export function MorePage({ role }: { role: Role }) {
  const { state, access, resetDemo } = useDemo();
  const navigate = useNavigate();
  const [confirmReset, setConfirmReset] = useState(false);

  const rows: { label: string; icon: typeof User; onClick: () => void; danger?: boolean }[] = [
    {
      label: 'Company Updates',
      icon: Megaphone,
      onClick: () => navigate(`/${role}/updates`),
    },
    {
      label: "What's New",
      icon: Sparkles,
      onClick: () => navigate(`/${role}/changelog`),
    },
    {
      label: 'Truck History (Unit #123)',
      icon: History,
      onClick: () => navigate(`/${role}/truck/t123`),
    },
    ...(role !== 'manager' && branding.modules.managerPreview
      ? [
          {
            label: 'Manager Preview',
            icon: BarChart3,
            onClick: () => {
              access.login('manager', 'Sarah Manager');
              navigate('/manager');
            },
          },
        ]
      : []),
    {
      label: 'Reset Demo',
      icon: RotateCcw,
      onClick: () => setConfirmReset(true),
      danger: true,
    },
    {
      label: 'Log Out',
      icon: LogOut,
      onClick: () => {
        access.logout();
        navigate('/');
      },
    },
  ];

  return (
    <div className="mx-auto max-w-xl">
      <PageHeader title="More" subtitle="Account & settings" />

      <Card className="flex items-center gap-3">
        <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[var(--brand-light)] text-[var(--brand-dark)]">
          <User size={24} />
        </div>
        <div>
          <div className="font-bold text-slate-900">{state.session?.name}</div>
          <div className="text-sm capitalize text-slate-500">
            {role} · {branding.companyName}
          </div>
        </div>
      </Card>

      <SectionTitle>Options</SectionTitle>
      <div className="space-y-2.5">
        {rows.map(({ label, icon: Icon, onClick, danger }) => (
          <Card key={label} onClick={onClick} className="flex items-center gap-3 py-3.5">
            <Icon size={20} className={danger ? 'text-red-600' : 'text-[var(--brand-dark)]'} />
            <span
              className={`flex-1 text-sm font-semibold ${danger ? 'text-red-600' : 'text-slate-800'}`}
            >
              {label}
            </span>
            <ChevronRight size={18} className="text-slate-300" />
          </Card>
        ))}
      </div>

      <p className="mt-6 text-center text-xs text-slate-400">
        {branding.appName} · {branding.demoLabel} · v{branding.version}
      </p>

      <Modal open={confirmReset} onClose={() => setConfirmReset(false)} title="Reset demo data?">
        <p className="text-sm text-slate-600">
          All inspections, work orders, messages and training progress will return to the
          original demo state so the demonstration can be replayed.
        </p>
        <div className="mt-4 flex gap-3">
          <Button variant="secondary" className="flex-1" onClick={() => setConfirmReset(false)}>
            Cancel
          </Button>
          <Button
            variant="danger"
            className="flex-1"
            onClick={() => {
              resetDemo();
              navigate('/');
            }}
          >
            Reset
          </Button>
        </div>
      </Modal>
    </div>
  );
}
