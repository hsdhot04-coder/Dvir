import {
  ChartCandlestick,
  ChartPie,
  Flag,
  Landmark,
  Ellipsis,
  LayoutDashboard,
  ListPlus,
  Repeat,
  Settings,
  Target,
  Upload,
  type LucideIcon,
} from 'lucide-react';

export interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  end?: boolean;
  /** Routes that should light this entry up, for the overflow tab. */
  activeFor?: string[];
}

/**
 * The mobile bottom bar, and it is capped at FIVE.
 *
 * The bar is a flex row of equal-width items with 10px labels; a sixth entry
 * starts truncating words and an eighth is unreadable. Everything past five
 * lives behind "More", which is a plain list page rather than a cramped menu.
 */
export const PRIMARY_NAV: NavItem[] = [
  { to: '/', label: 'Home', icon: LayoutDashboard, end: true },
  { to: '/transactions', label: 'Activity', icon: ListPlus },
  { to: '/reports', label: 'Reports', icon: ChartPie },
  { to: '/budgets', label: 'Budgets', icon: Target },
  {
    to: '/more',
    label: 'More',
    icon: Ellipsis,
    activeFor: ['/accounts', '/goals', '/investments', '/recurring', '/import', '/settings'],
  },
];

/** The desktop sidebar has no slot limit, so it shows everything, grouped. */
export const SIDEBAR_SECTIONS: Array<{ title: string; items: NavItem[] }> = [
  {
    title: 'Overview',
    items: [
      { to: '/', label: 'Home', icon: LayoutDashboard, end: true },
      { to: '/reports', label: 'Reports', icon: ChartPie },
    ],
  },
  {
    title: 'Money',
    items: [
      { to: '/transactions', label: 'Activity', icon: ListPlus },
      { to: '/accounts', label: 'Accounts', icon: Landmark },
      { to: '/budgets', label: 'Budgets', icon: Target },
      { to: '/goals', label: 'Goals', icon: Flag },
      { to: '/investments', label: 'Investments', icon: ChartCandlestick },
      { to: '/recurring', label: 'Recurring', icon: Repeat },
    ],
  },
  {
    title: 'Tools',
    items: [{ to: '/import', label: 'Import', icon: Upload }],
  },
];

/** Everything the "More" page lists. */
export const MORE_ITEMS: NavItem[] = [
  { to: '/accounts', label: 'Accounts', icon: Landmark },
  { to: '/goals', label: 'Goals', icon: Flag },
  { to: '/investments', label: 'Investments', icon: ChartCandlestick },
  { to: '/recurring', label: 'Recurring', icon: Repeat },
  { to: '/import', label: 'Import', icon: Upload },
  { to: '/settings', label: 'Settings', icon: Settings },
];
