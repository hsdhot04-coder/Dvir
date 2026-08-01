import {
  ArrowLeftRight,
  Banknote,
  Car,
  Circle,
  CircleHelp,
  Clapperboard,
  Gift,
  HeartPulse,
  House,
  PiggyBank,
  Plane,
  Receipt,
  Repeat,
  ShieldCheck,
  ShoppingBag,
  ShoppingCart,
  Sparkles,
  UtensilsCrossed,
  type LucideIcon,
} from 'lucide-react';

/**
 * Explicit icon registry for user-assignable category icons.
 *
 * Deliberately not `import * as Icons from 'lucide-react'` — a namespace import
 * defeats tree shaking and pulls the entire icon set (well over a megabyte)
 * into the entry chunk. Categories can only carry an icon named here.
 */
export const CATEGORY_ICONS: Record<string, LucideIcon> = {
  ArrowLeftRight,
  Banknote,
  Car,
  CircleHelp,
  Clapperboard,
  Gift,
  HeartPulse,
  House,
  PiggyBank,
  Plane,
  Receipt,
  Repeat,
  ShieldCheck,
  ShoppingBag,
  ShoppingCart,
  Sparkles,
  UtensilsCrossed,
};

export const CATEGORY_ICON_NAMES = Object.keys(CATEGORY_ICONS);

export const FALLBACK_ICON: LucideIcon = Circle;

export function iconFor(name: string | undefined): LucideIcon {
  return (name && CATEGORY_ICONS[name]) || FALLBACK_ICON;
}
