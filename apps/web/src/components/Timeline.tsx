import type { TruckEvent } from '../types';
import { fmtDateTime } from '../utils/dates';

export function Timeline({ events }: { events: TruckEvent[] }) {
  const sorted = [...events].sort(
    (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime(),
  );
  return (
    <ol className="relative ml-2 border-l-2 border-slate-200 pl-5">
      {sorted.map((ev) => (
        <li key={ev.id} className="relative pb-5 last:pb-0">
          <span className="absolute -left-[27px] top-1 h-3 w-3 rounded-full border-2 border-white bg-[var(--brand)]" />
          <div className="text-sm font-semibold text-slate-800">{ev.label}</div>
          <div className="text-xs text-slate-500">{fmtDateTime(ev.date)}</div>
        </li>
      ))}
    </ol>
  );
}
