import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { Suspense } from 'react';
import { Plus, Settings } from 'lucide-react';
import { PRIMARY_NAV, SIDEBAR_SECTIONS, type NavItem } from './navigation';
import { cn } from '@/lib/cn';
import { Toaster } from '@/components/ui/Toaster';
import { UpdatePrompt } from './UpdatePrompt';
import { BackupNudge } from './BackupNudge';

export function AppShell() {
  const navigate = useNavigate();
  const location = useLocation();

  const isActive = (item: NavItem): boolean =>
    item.activeFor?.some((path) => location.pathname.startsWith(path)) ?? false;

  return (
    <div className="min-h-dvh bg-[var(--color-surface-2)] text-[var(--color-ink)]">
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 hidden w-56 flex-col overflow-y-auto border-r border-[var(--color-line)] bg-[var(--color-surface)] p-4 lg:flex">
        <div className="mb-6 flex items-center gap-2 px-2">
          <img src={`${import.meta.env.BASE_URL}favicon.svg`} alt="" width={28} height={28} className="rounded-lg" />
          <span className="text-sm font-semibold">DVIR</span>
        </div>

        <nav className="flex flex-col gap-4">
          {SIDEBAR_SECTIONS.map((section) => (
            <div key={section.title}>
              <p className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-wide text-[var(--color-ink-3)]">
                {section.title}
              </p>
              <div className="flex flex-col gap-0.5">
                {section.items.map(({ to, label, icon: Icon, end }) => (
                  <NavLink
                    key={to}
                    to={to}
                    end={end}
                    className={({ isActive: active }) =>
                      cn(
                        'flex items-center gap-3 rounded-xl px-3 py-2 text-sm transition-colors',
                        active
                          ? 'bg-[var(--color-brand)]/12 font-medium text-[var(--color-brand-ink)]'
                          : 'text-[var(--color-ink-2)] hover:bg-[var(--color-surface-2)]',
                      )
                    }
                  >
                    <Icon size={18} aria-hidden />
                    {label}
                  </NavLink>
                ))}
              </div>
            </div>
          ))}
        </nav>

        <div className="mt-auto pt-4">
          <NavLink
            to="/settings"
            className={({ isActive: active }) =>
              cn(
                'flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm',
                active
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

      {/* Floating action button — a new DVIR is the primary action on every
          screen except the New DVIR form itself, where it would cover Submit. */}
      {!location.pathname.startsWith('/dvirs/new') && (
        <button
          type="button"
          onClick={() => navigate('/dvirs/new')}
          aria-label="New DVIR"
          className={cn(
            'fixed right-4 z-30 flex h-14 w-14 items-center justify-center rounded-full',
            'bg-[var(--color-brand)] text-white shadow-lg active:scale-95 transition-transform',
            'bottom-[calc(4.75rem+env(safe-area-inset-bottom))] lg:bottom-8',
          )}
        >
          <Plus size={26} aria-hidden />
        </button>
      )}

      {/* Mobile bottom nav */}
      <nav className="fixed inset-x-0 bottom-0 z-20 border-t border-[var(--color-line)] bg-[var(--color-surface)]/95 backdrop-blur safe-bottom lg:hidden">
        <ul className="flex">
          {PRIMARY_NAV.map((item) => (
            <li key={item.to} className="flex-1">
              <NavLink
                to={item.to}
                end={item.end}
                className={({ isActive: active }) =>
                  cn(
                    'flex flex-col items-center gap-0.5 py-2 text-[10px] font-medium',
                    active || isActive(item)
                      ? 'text-[var(--color-brand-ink)]'
                      : 'text-[var(--color-ink-3)]',
                  )
                }
              >
                <item.icon size={20} aria-hidden />
                {item.label}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>

      <Toaster />
    </div>
  );
}
