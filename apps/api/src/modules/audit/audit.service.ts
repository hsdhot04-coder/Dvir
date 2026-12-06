import type { Tx } from '../../lib/prisma.js';
import { prisma } from '../../lib/prisma.js';

export const AuditAction = {
  USER_LOGIN: 'USER_LOGIN',
  USER_LOGIN_FAILED: 'USER_LOGIN_FAILED',
  USER_LOGOUT: 'USER_LOGOUT',
  USER_CREATED: 'USER_CREATED',
  USER_ROLE_CHANGED: 'USER_ROLE_CHANGED',
  USER_DEACTIVATED: 'USER_DEACTIVATED',
  PASSWORD_RESET_REQUESTED: 'PASSWORD_RESET_REQUESTED',
  PASSWORD_RESET_COMPLETED: 'PASSWORD_RESET_COMPLETED',
  TRUCK_CREATED: 'TRUCK_CREATED',
  TRUCK_UPDATED: 'TRUCK_UPDATED',
  TRUCK_STATUS_CHANGED: 'TRUCK_STATUS_CHANGED',
  TRUCK_ARCHIVED: 'TRUCK_ARCHIVED',
  TRUCK_RELEASED: 'TRUCK_RELEASED',
  DRIVER_ASSIGNED: 'DRIVER_ASSIGNED',
  DVIR_SUBMITTED: 'DVIR_SUBMITTED',
  DVIR_EDITED: 'DVIR_EDITED',
  DVIR_VOIDED: 'DVIR_VOIDED',
  DEFECT_CREATED: 'DEFECT_CREATED',
  WORK_ORDER_CREATED: 'WORK_ORDER_CREATED',
  WORK_ORDER_ASSIGNED: 'WORK_ORDER_ASSIGNED',
  WORK_ORDER_UPDATED: 'WORK_ORDER_UPDATED',
  WORK_ORDER_COMPLETED: 'WORK_ORDER_COMPLETED',
  WORK_ORDER_APPROVED: 'WORK_ORDER_APPROVED',
  WORK_ORDER_RETURNED: 'WORK_ORDER_RETURNED',
} as const;

export type AuditActionKey = (typeof AuditAction)[keyof typeof AuditAction];

export interface AuditInput {
  companyId?: string | null;
  actorId?: string | null;
  action: AuditActionKey;
  objectType?: string;
  objectId?: string;
  ip?: string | null;
  metadata?: Record<string, unknown>;
}

/**
 * Records a security- or operations-relevant event. Accepts a transaction
 * client so an audit row commits atomically with the change it describes.
 * Never store credentials or tokens in metadata.
 */
export async function recordAudit(input: AuditInput, tx: Tx = prisma) {
  await tx.auditLog.create({
    data: {
      companyId: input.companyId ?? null,
      actorId: input.actorId ?? null,
      action: input.action,
      objectType: input.objectType ?? null,
      objectId: input.objectId ?? null,
      ip: input.ip ?? null,
      metadata: (input.metadata ?? undefined) as never,
    },
  });
}
