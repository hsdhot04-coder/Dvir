import type { Tx } from '../../lib/prisma.js';
import { prisma } from '../../lib/prisma.js';
import { logger } from '../../lib/logger.js';

export const NotificationType = {
  NEW_DVIR: 'NEW_DVIR',
  DEFECT_REPORTED: 'DEFECT_REPORTED',
  WORK_ORDER_CREATED: 'WORK_ORDER_CREATED',
  WORK_ORDER_ASSIGNED: 'WORK_ORDER_ASSIGNED',
  REPAIR_STARTED: 'REPAIR_STARTED',
  WAITING_FOR_PARTS: 'WAITING_FOR_PARTS',
  REPAIR_COMPLETED: 'REPAIR_COMPLETED',
  MANAGER_APPROVAL: 'MANAGER_APPROVAL',
  TRUCK_RELEASED: 'TRUCK_RELEASED',
  TRAINING_ASSIGNED: 'TRAINING_ASSIGNED',
  TRAINING_OVERDUE: 'TRAINING_OVERDUE',
  NEW_POLICY: 'NEW_POLICY',
} as const;

export type NotificationTypeKey = (typeof NotificationType)[keyof typeof NotificationType];

export interface NotifyInput {
  companyId: string;
  userIds: string[];
  type: NotificationTypeKey;
  title: string;
  body: string;
  data?: Record<string, unknown>;
}

/**
 * Channel abstraction. The in-app channel is the only one implemented for
 * V1; email, SMS and push register here later without business logic in
 * any module needing to know which providers exist.
 */
export interface NotificationChannel {
  readonly name: string;
  deliver(input: NotifyInput): Promise<void>;
}

const channels: NotificationChannel[] = [];

export function registerChannel(channel: NotificationChannel) {
  channels.push(channel);
}

/**
 * Persists an in-app notification per recipient, then fans out to any
 * registered external channels. Accepts a transaction so notifications
 * commit together with the event that produced them.
 */
export async function notify(input: NotifyInput, tx: Tx = prisma) {
  if (input.userIds.length === 0) return;

  await tx.notification.createMany({
    data: input.userIds.map((userId) => ({
      companyId: input.companyId,
      userId,
      type: input.type,
      title: input.title,
      body: input.body,
      data: (input.data ?? undefined) as never,
    })),
  });

  for (const channel of channels) {
    // External delivery must never fail the originating transaction.
    void channel.deliver(input).catch((err) => {
      logger.error({ err, channel: channel.name, type: input.type }, 'notification delivery failed');
    });
  }
}

/** Users in a company holding any of the given role keys. */
export async function recipientsByRole(
  companyId: string,
  roleKeys: string[],
  tx: Tx = prisma,
): Promise<string[]> {
  const users = await tx.user.findMany({
    where: {
      companyId,
      status: 'ACTIVE',
      roles: { some: { role: { key: { in: roleKeys } } } },
    },
    select: { id: true },
  });
  return users.map((u) => u.id);
}
