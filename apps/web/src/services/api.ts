/**
 * Future backend module map.
 *
 * The demo runs entirely on local state (see src/store/DemoContext.tsx),
 * but every store action is grouped under one of these module names —
 * access, fleet, inspect, repair, notify, training, policy — so going to
 * production means replacing each group's implementation with a fetch
 * client against the matching endpoint, without touching the screens.
 */
export const API_MODULES = {
  access: { module: 'AccessCore', endpoint: '/api/v1/access' },
  fleet: { module: 'FleetCore', endpoint: '/api/v1/fleet' },
  inspect: { module: 'InspectFlow', endpoint: '/api/v1/inspect' },
  repair: { module: 'RepairFlow', endpoint: '/api/v1/repair' },
  assets: { module: 'AssetVault', endpoint: '/api/v1/assets' },
  training: { module: 'TrainingHub', endpoint: '/api/v1/training' },
  policy: { module: 'PolicyCenter', endpoint: '/api/v1/policy' },
  notify: { module: 'NotifyCore', endpoint: '/api/v1/notify' },
  report: { module: 'ReportCore', endpoint: '/api/v1/report' },
  admin: { module: 'AdminCore', endpoint: '/api/v1/admin' },
} as const;

/** Demo credentials — placeholder only. Production auth lives in AccessCore. */
export const DEMO_PASSWORD = 'demo';
