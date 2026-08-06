import { Link } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import { MORE_ITEMS } from '@/components/layout/navigation';
import { Card } from '@/components/ui/misc';

/**
 * The overflow destination for the five-slot mobile bar.
 *
 * A plain list rather than a popover menu: it is reachable, scrollable, and
 * absorbs future sections without any of them fighting for a tab.
 */
export default function MorePage() {
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-xl font-semibold">More</h1>
      <Card className="p-0">
        <ul className="divide-y divide-[var(--color-line)]">
          {MORE_ITEMS.map(({ to, label, icon: Icon }) => (
            <li key={to}>
              <Link
                to={to}
                className="flex items-center gap-3 px-4 py-3.5 text-sm hover:bg-[var(--color-surface-2)]"
              >
                <Icon size={18} className="shrink-0 text-[var(--color-ink-3)]" aria-hidden />
                <span className="grow">{label}</span>
                <ChevronRight size={16} className="shrink-0 text-[var(--color-ink-3)]" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
