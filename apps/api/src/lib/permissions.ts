/**
 * Central permission catalogue. Screens and endpoints both reference these
 * keys; no permission logic is written inline in a route handler.
 */
export const PERMISSIONS = {
  // DVIR / InspectFlow
  DVIR_VIEW: 'dvir.view',
  DVIR_VIEW_ALL: 'dvir.view_all',
  DVIR_CREATE: 'dvir.create',
  DVIR_EDIT: 'dvir.edit',
  DVIR_SUBMIT: 'dvir.submit',
  DVIR_APPROVE: 'dvir.approve',
  DVIR_VOID: 'dvir.void',

  // Work orders / RepairFlow
  WORKORDER_VIEW: 'workorder.view',
  WORKORDER_CREATE: 'workorder.create',
  WORKORDER_ASSIGN: 'workorder.assign',
  WORKORDER_CLAIM: 'workorder.claim',
  WORKORDER_EDIT: 'workorder.edit',
  WORKORDER_COMPLETE: 'workorder.complete',
  WORKORDER_APPROVE: 'workorder.approve',

  // Fleet / FleetCore
  TRUCK_VIEW: 'truck.view',
  TRUCK_CREATE: 'truck.create',
  TRUCK_EDIT: 'truck.edit',
  TRUCK_ARCHIVE: 'truck.archive',
  TRUCK_RELEASE: 'truck.release',

  // Users
  USER_VIEW: 'user.view',
  USER_CREATE: 'user.create',
  USER_EDIT: 'user.edit',
  USER_DEACTIVATE: 'user.deactivate',

  // Platform
  COMPANY_MANAGE: 'company.manage',
  AUDIT_VIEW: 'audit.view',
  PLATFORM_ADMIN: 'platform.admin',
} as const;

export type PermissionKey = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];

export const ROLE_KEYS = {
  SUPER_ADMIN: 'SUPER_ADMIN',
  COMPANY_MANAGER: 'COMPANY_MANAGER',
  DRIVER: 'DRIVER',
  MECHANIC: 'MECHANIC',
} as const;

export type RoleKey = (typeof ROLE_KEYS)[keyof typeof ROLE_KEYS];

const P = PERMISSIONS;

/**
 * Default permission grants per system role. Roles are stored in the
 * database, so a company can later be given custom roles without a
 * code change — this map only seeds the built-in ones.
 */
export const ROLE_PERMISSIONS: Record<RoleKey, PermissionKey[]> = {
  SUPER_ADMIN: Object.values(P),

  COMPANY_MANAGER: [
    P.DVIR_VIEW, P.DVIR_VIEW_ALL, P.DVIR_APPROVE, P.DVIR_VOID,
    P.WORKORDER_VIEW, P.WORKORDER_CREATE, P.WORKORDER_ASSIGN, P.WORKORDER_EDIT,
    P.WORKORDER_APPROVE,
    P.TRUCK_VIEW, P.TRUCK_CREATE, P.TRUCK_EDIT, P.TRUCK_ARCHIVE, P.TRUCK_RELEASE,
    P.USER_VIEW, P.USER_CREATE, P.USER_EDIT, P.USER_DEACTIVATE,
    P.COMPANY_MANAGE, P.AUDIT_VIEW,
  ],

  DRIVER: [
    P.DVIR_VIEW, P.DVIR_CREATE, P.DVIR_EDIT, P.DVIR_SUBMIT,
    P.TRUCK_VIEW,
    P.WORKORDER_VIEW,
  ],

  MECHANIC: [
    P.DVIR_VIEW, P.DVIR_VIEW_ALL,
    P.WORKORDER_VIEW, P.WORKORDER_CLAIM, P.WORKORDER_EDIT, P.WORKORDER_COMPLETE,
    P.TRUCK_VIEW,
  ],
};

export const ALL_PERMISSIONS: PermissionKey[] = Object.values(P);
