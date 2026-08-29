import type { Role } from '../types';

/**
 * White-label configuration. A customer deployment would swap this object
 * (or load it from /api/v1/admin) to rebrand the app: name, logo, colors,
 * terminology, and enabled modules — no component changes required.
 */
export const branding = {
  companyName: 'Demo Transportation',
  appName: 'DVIR Fleet',
  tagline: 'Vehicle Inspection & Maintenance',
  demoLabel: 'SAMPLE DEMO',
  version: '0.2.0',
  /** Attribution shown in the app footer. Swap per white-label deployment. */
  poweredBy: { label: 'HYEB.DE', url: 'https://hyeb.de' },
  roles: {
    driver: {
      label: 'Driver',
      color: '#16a34a',
      dark: '#15803d',
      light: '#dcfce7',
      faint: '#f0fdf4',
    },
    mechanic: {
      label: 'Mechanic',
      color: '#2563eb',
      dark: '#1d4ed8',
      light: '#dbeafe',
      faint: '#eff6ff',
    },
    manager: {
      label: 'Manager',
      color: '#7c3aed',
      dark: '#6d28d9',
      light: '#ede9fe',
      faint: '#f5f3ff',
    },
  } satisfies Record<Role, unknown> as Record<
    Role,
    { label: string; color: string; dark: string; light: string; faint: string }
  >,
  modules: {
    inspections: true,
    workOrders: true,
    training: true,
    policy: true,
    managerPreview: true,
  },
};

export function roleTheme(role: Role): React.CSSProperties {
  const r = branding.roles[role];
  return {
    '--brand': r.color,
    '--brand-dark': r.dark,
    '--brand-light': r.light,
    '--brand-faint': r.faint,
  } as React.CSSProperties;
}
