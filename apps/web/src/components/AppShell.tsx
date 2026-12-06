import type { ReactNode } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import {
  ClipboardList,
  Home,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquare,
  PlaySquare,
  Truck,
  Wrench,
} from 'lucide-react';
import type { Role } from '../types';
import { branding, roleTheme } from '../config/branding';
import { useDemo } from '../store/DemoContext';
import { DemoChip } from './ui';
import { Footer } from './Footer';

interface NavItem {
  to: string;
  label: string;
  icon: typeof Home;
  badge?: number;
}

function useNavItems(role: Role): NavItem[] {
  const { state } = useDemo();
  if (role === 'driver') {
    const unread = state.messages.filter((m) => m.role === 'driver' && !m.read).length;
    return [
      { to: '/driver', label: 'Home', icon: Home },
      { to: '/driver/inspections', label: 'DVIR', icon: ClipboardList },
      { to: '/driver/training', label: 'Training', icon: PlaySquare },
      { to: '/driver/messages', label: 'Messages', icon: MessageSquare, badge: unread },
      { to: '/driver/more', label: 'More', icon: Menu },
    ];
  }
  if (role === 'mechanic') {
    const pending = state.inspections.filter((i) => i.status === 'pending').length;
    return [
      { to: '/mechanic', label: 'Dashboard', icon: LayoutDashboard },
      { to: '/mechanic/inspections', label: 'Inspections', icon: ClipboardList, badge: pending },
      { to: '/mechanic/workorders', label: 'Work Orders', icon: Wrench },
      { to: '/mechanic/training', label: 'Training', icon: PlaySquare },
      { to: '/mechanic/more', label: 'More', icon: Menu },
    ];
  }
  return [
    { to: '/manager', label: 'Fleet', icon: Truck },
    { to: '/manager/more', label: 'More', icon: Menu },
  ];
}

function NavBadge({ count }: { count?: number }) {
  if (!count) return null;
  return (
    <span className="absolute -right-2 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-red-600 px-1 text-[11px] font-bold text-white">
      {count}
    </span>
  );
}

/**
 * Role-themed application shell: header with demo label, bottom navigation
 * on mobile, sidebar navigation on desktop.
 */
export function AppShell({ role, children }: { role: Role; children: ReactNode }) {
  const items = useNavItems(role);
  const { state, access } = useDemo();
  const navigate = useNavigate();

  return (
    <div style={roleTheme(role)} className="min-h-dvh bg-slate-100">
      {/* Header */}
      <header className="sticky top-0 z-40 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--brand)] text-white">
              <Truck size={20} />
            </div>
            <div className="leading-tight">
              <div className="text-sm font-bold text-slate-900">{branding.appName}</div>
              <div className="text-xs text-slate-500">{branding.companyName}</div>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <DemoChip />
            <button
              className="hidden items-center gap-1.5 text-sm font-medium text-slate-500 hover:text-slate-800 md:flex"
              onClick={() => {
                access.logout();
                navigate('/');
              }}
            >
              <LogOut size={16} /> Log out
            </button>
          </div>
        </div>
      </header>

      <div className="mx-auto flex max-w-5xl">
        {/* Desktop sidebar */}
        <aside className="sticky top-[61px] hidden h-[calc(100dvh-61px)] w-56 shrink-0 flex-col gap-1 border-r border-slate-200 bg-white p-3 md:flex">
          {items.map(({ to, label, icon: Icon, badge }) => (
            <NavLink
              key={to}
              to={to}
              end={to === `/${role}`}
              className={({ isActive }) =>
                `relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors ${
                  isActive
                    ? 'bg-[var(--brand-light)] text-[var(--brand-dark)]'
                    : 'text-slate-600 hover:bg-slate-100'
                }`
              }
            >
              <span className="relative">
                <Icon size={20} />
                <NavBadge count={badge} />
              </span>
              {label}
            </NavLink>
          ))}
          <div className="mt-auto rounded-xl bg-slate-50 p-3 text-xs text-slate-500">
            Signed in as
            <div className="font-semibold text-slate-800">{state.session?.name}</div>
            <div className="capitalize">{role}</div>
          </div>
        </aside>

        {/* Content */}
        <main className="min-w-0 flex-1 px-4 pb-28 pt-4 md:pb-10">
          {children}
          <Footer />
        </main>
      </div>

      {/* Mobile bottom navigation */}
      <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-200 bg-white pb-[env(safe-area-inset-bottom)] md:hidden">
        <div className="mx-auto flex max-w-md items-stretch justify-around">
          {items.map(({ to, label, icon: Icon, badge }) => (
            <NavLink
              key={to}
              to={to}
              end={to === `/${role}`}
              className={({ isActive }) =>
                `flex min-w-0 flex-1 flex-col items-center gap-0.5 py-2.5 text-[11px] font-medium ${
                  isActive ? 'text-[var(--brand)]' : 'text-slate-400'
                }`
              }
            >
              <span className="relative">
                <Icon size={22} />
                <NavBadge count={badge} />
              </span>
              <span className="truncate">{label}</span>
            </NavLink>
          ))}
        </div>
      </nav>
    </div>
  );
}

/** Simple back-navigation page header used inside flows. */
export function PageHeader({
  title,
  subtitle,
  onBack,
}: {
  title: string;
  subtitle?: string;
  onBack?: () => void;
}) {
  return (
    <div className="mb-4 flex items-center gap-3">
      {onBack && (
        <button
          onClick={onBack}
          aria-label="Back"
          className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
        >
          ‹
        </button>
      )}
      <div>
        <h1 className="text-lg font-bold text-slate-900">{title}</h1>
        {subtitle && <p className="text-sm text-slate-500">{subtitle}</p>}
      </div>
    </div>
  );
}
