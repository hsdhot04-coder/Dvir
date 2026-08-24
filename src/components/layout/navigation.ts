import {
  ClipboardList,
  LayoutDashboard,
  Settings,
  Truck,
  Wrench,
  type LucideIcon,
} from 'lucide-react';

export interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  end?: boolean;
  /** Routes that should light this entry up beyond a prefix match. */
  activeFor?: string[];
}

/**
 * The mobile bottom bar, and it is capped at FIVE.
 *
 * The bar is a flex row of equal-width items with 10px labels; a sixth entry
 * starts truncating words. Five is exactly what this app needs: the two roles
 * (DVIRs = driver, Tickets = shop) plus home, fleet and settings.
 */
export const PRIMARY_NAV: NavItem[] = [
  { to: '/', label: 'Home', icon: LayoutDashboard, end: true },
  { to: '/dvirs', label: 'DVIRs', icon: ClipboardList, activeFor: ['/dvirs'] },
  { to: '/tickets', label: 'Tickets', icon: Wrench, activeFor: ['/tickets'] },
  { to: '/vehicles', label: 'Vehicles', icon: Truck },
  { to: '/settings', label: 'Settings', icon: Settings },
];

/** The desktop sidebar has no slot limit, so it shows everything, grouped by role. */
export const SIDEBAR_SECTIONS: Array<{ title: string; items: NavItem[] }> = [
  {
    title: 'Overview',
    items: [{ to: '/', label: 'Home', icon: LayoutDashboard, end: true }],
  },
  {
    title: 'Driver',
    items: [{ to: '/dvirs', label: 'DVIRs', icon: ClipboardList }],
  },
  {
    title: 'Shop',
    items: [
      { to: '/tickets', label: 'Tickets', icon: Wrench },
      { to: '/vehicles', label: 'Vehicles', icon: Truck },
    ],
  },
];
