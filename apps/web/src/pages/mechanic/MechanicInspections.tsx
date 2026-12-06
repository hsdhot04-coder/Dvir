import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { InspectionStatus } from '../../types';
import { useDemo } from '../../store/DemoContext';
import { PageHeader } from '../../components/AppShell';
import { EmptyState } from '../../components/ui';
import { InspectionCard } from '../../components/cards';

type Filter = 'all' | 'pending' | 'in_progress' | 'completed';

const FILTERS: { key: Filter; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'pending', label: 'Pending' },
  { key: 'in_progress', label: 'In Progress' },
  { key: 'completed', label: 'Completed' },
];

export function MechanicInspections() {
  const { state, truckById } = useDemo();
  const navigate = useNavigate();
  const [filter, setFilter] = useState<Filter>('all');

  const list = state.inspections
    .filter((i) => i.status !== 'draft')
    .filter((i) => filter === 'all' || i.status === (filter as InspectionStatus));

  return (
    <div className="mx-auto max-w-xl">
      <PageHeader title="Inspections" subtitle="Submitted DVIRs" />

      <div className="mb-4 flex gap-2 overflow-x-auto pb-1">
        {FILTERS.map((f) => (
          <button
            key={f.key}
            onClick={() => setFilter(f.key)}
            className={`shrink-0 rounded-full px-4 py-2 text-sm font-semibold transition-colors ${
              filter === f.key
                ? 'bg-[var(--brand)] text-white'
                : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>

      <div className="space-y-3">
        {list.length === 0 ? (
          <EmptyState text="No inspections match this filter." />
        ) : (
          list.map((insp) => (
            <InspectionCard
              key={insp.id}
              inspection={insp}
              truck={truckById(insp.truckId)}
              showDriver
              onClick={() => navigate(`/mechanic/inspections/${insp.id}`)}
            />
          ))
        )}
      </div>
    </div>
  );
}
