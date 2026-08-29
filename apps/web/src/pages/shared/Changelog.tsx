import { useNavigate } from 'react-router-dom';
import type { Role } from '../../types';
import { CHANGELOG } from '../../data/changelog';
import { branding } from '../../config/branding';
import { PageHeader } from '../../components/AppShell';
import { Card } from '../../components/ui';
import { fmtDate } from '../../utils/dates';

const KIND_STYLES: Record<string, string> = {
  added: 'bg-green-100 text-green-800',
  changed: 'bg-blue-100 text-blue-800',
  fixed: 'bg-amber-100 text-amber-800',
};

export function ChangelogPage({ role }: { role: Role }) {
  const navigate = useNavigate();

  return (
    <div className="mx-auto max-w-xl">
      <PageHeader
        title="What's New"
        subtitle={`${branding.appName} release history`}
        onBack={() => navigate(`/${role}/more`)}
      />

      <div className="space-y-3">
        {CHANGELOG.map((entry, i) => (
          <Card key={entry.version}>
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-lg bg-[var(--brand)] px-2.5 py-1 text-sm font-bold text-white">
                v{entry.version}
              </span>
              {i === 0 && (
                <span className="rounded-full bg-[var(--brand-light)] px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide text-[var(--brand-dark)]">
                  Current
                </span>
              )}
              <span className="ml-auto text-sm text-slate-500">{fmtDate(entry.date)}</span>
            </div>

            <h2 className="mt-2 font-bold text-slate-900">{entry.title}</h2>

            <ul className="mt-2 flex flex-col gap-2.5">
              {entry.changes.map((c, idx) => (
                <li key={idx} className="flex gap-2.5">
                  <span
                    className={`mt-0.5 h-fit shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${KIND_STYLES[c.kind]}`}
                  >
                    {c.kind}
                  </span>
                  <span className="text-sm text-slate-600">{c.text}</span>
                </li>
              ))}
            </ul>
          </Card>
        ))}
      </div>
    </div>
  );
}
