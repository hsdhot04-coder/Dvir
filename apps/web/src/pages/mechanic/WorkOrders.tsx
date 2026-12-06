import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { WorkOrderStatus } from '../../types';
import { useDemo } from '../../store/DemoContext';
import { PageHeader } from '../../components/AppShell';
import { EmptyState } from '../../components/ui';
import { WorkOrderCard } from '../../components/cards';

type Filter = 'active' | 'all' | 'completed';

export function WorkOrders() {
  const { state, truckById } = useDemo();
  const navigate = useNavigate();
  const [filter, setFilter] = useState<Filter>('active');

  const matches = (status: WorkOrderStatus) =>
    filter === 'all' ||
    (filter === 'active' ? status !== 'completed' : status === 'completed');

  const list = state.workOrders.filter((w) => matches(w.status));

  return (
    <div className="mx-auto max-w-xl">
      <PageHeader title="Work Orders" subtitle="Repairs and maintenance" />

      <div className="mb-4 flex gap-2">
        {(['active', 'completed', 'all'] as Filter[]).map((f) => (
          <button
            key={f}
            onClick={() => setFilter(f)}
            className={`rounded-full px-4 py-2 text-sm font-semibold capitalize transition-colors ${
              filter === f
                ? 'bg-[var(--brand)] text-white'
                : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
            }`}
          >
            {f}
          </button>
        ))}
      </div>

      <div className="space-y-3">
        {list.length === 0 ? (
          <EmptyState text="No active work orders." />
        ) : (
          list.map((wo) => (
            <WorkOrderCard
              key={wo.id}
              workOrder={wo}
              truck={truckById(wo.truckId)}
              onClick={() => navigate(`/mechanic/workorders/${wo.id}`)}
            />
          ))
        )}
      </div>
    </div>
  );
}
