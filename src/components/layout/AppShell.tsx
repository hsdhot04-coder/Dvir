import { NavLink, Outlet } from 'react-router-dom';
import { Suspense } from 'react';
import { LayoutDashboard, ListPlus, Repeat, Target, Upload, Plus, Settings } from 'lucide-react';
import { cn } from '@/lib/cn';
import { Toaster } from '@/components/ui/Toaster';
import { useUiStore } from '@/stores/uiStore';
import { UpdatePrompt } from './UpdatePrompt';
import { BackupNudge } from './BackupNudge';

const NAV = [
  { to: '/', label: 'Home', icon: LayoutDashboard, end: true },
  { to: '/transactions', label: 'Activity', icon: ListPlus, end: false },
  { to: '/budgets', label: 'Budgets', icon: Target, end: false },
  { to: '/recurring', label: 'Recurring', icon: Repeat, end: false },
  { to: '/import', label: 'Import', icon: Upload, end: false },
];

export function AppShell() {
  const setQuickAddOpen = useUiStore((s) => s.setQuickAddOpen);

  return (
    <div className="min-h-dvh bg-[var(--color-surface-2)] text-[var(--color-ink)]">
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 hidden w-56 flex-col border-r border-[var(--color-line)] bg-[var(--color-surface)] p-4 lg:flex">
        <div className="mb-6 flex items-center gap-2 px-2">
          <img src="/favicon.svg" alt="" width={28} height={28} className="rounded-lg" />
          <span className="text-sm font-semibold">Expenses</span>
        </div>
        <nav className="flex flex-col gap-1">
          {NAV.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) =>
                cn(
                  'flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition-colors',
                  isActive
                    ? 'bg-[var(--color-brand)]/12 font-medium text-[var(--color-brand-ink)]'
                    : 'text-[var(--color-ink-2)] hover:bg-[var(--color-surface-2)]',
                )
              }
            >
              <Icon size={18} aria-hidden />
              {label}
            </NavLink>
          ))}
        </nav>
        <div className="mt-auto">
          <NavLink
            to="/settings"
            className={({ isActive }) =>
              cn(
                'flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm',
                isActive
                  ? 'bg-[var(--color-brand)]/12 font-medium text-[var(--color-brand-ink)]'
                  : 'text-[var(--color-ink-2)] hover:bg-[var(--color-surface-2)]',
              )
            }
          >
            <Settings size={18} aria-hidden />
            Settings
          </NavLink>
        </div>
      </aside>

      <div className="lg:pl-56">
        <UpdatePrompt />
        <BackupNudge />
        <main className="mx-auto w-full max-w-3xl px-4 pb-28 pt-4 safe-top lg:pb-10">
          <Suspense
            fallback={
              <div className="flex justify-center py-20 text-sm text-[var(--color-ink-3)]">
                Loading…
              </div>
            }
          >
            <Outlet />
          </Suspense>
        </main>
      </div>

      {/* Floating add button — the primary action on every screen. */}
      <button
        type="button"
        onClick={() => setQuickAddOpen(true)}
        aria-label="Add expense"
        className={cn(
          'fixed right-4 z-30 flex h-14 w-14 items-center justify-center rounded-full',
          'bg-[var(--color-brand)] text-white shadow-lg active:scale-95 transition-transform',
          'bottom-[calc(4.75rem+env(safe-area-inset-bottom))] lg:bottom-8',
        )}
      >
        <Plus size={26} aria-hidden />
      </button>

      {/* Mobile bottom nav */}
      <nav className="fixed inset-x-0 bottom-0 z-20 border-t border-[var(--color-line)] bg-[var(--color-surface)]/95 backdrop-blur safe-bottom lg:hidden">
        <ul className="flex">
          {NAV.map(({ to, label, icon: Icon, end }) => (
            <li key={to} className="flex-1">
              <NavLink
                to={to}
                end={end}
                className={({ isActive }) =>
                  cn(
                    'flex flex-col items-center gap-0.5 py-2 text-[10px] font-medium',
                    isActive ? 'text-[var(--color-brand-ink)]' : 'text-[var(--color-ink-3)]',
                  )
                }
              >
                <Icon size={20} aria-hidden />
                {label}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>

      <Toaster />
    </div>
  );
}
