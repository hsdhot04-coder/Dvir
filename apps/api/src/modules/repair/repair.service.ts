import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma.js';
import { Errors } from '../../lib/errors.js';
import { nextNumber } from '../../lib/numbering.js';
import { AuditAction, recordAudit } from '../audit/audit.service.js';
import { NotificationType, notify, recipientsByRole } from '../notify/notify.service.js';
import { ROLE_KEYS } from '../../lib/permissions.js';

export interface Actor {
  id: string;
  companyId: string;
  ip?: string | null;
}

const PRIORITY_RANK = { CRITICAL: 0, HIGH: 1, MEDIUM: 2, LOW: 3 } as const;

export async function listWorkOrders(
  companyId: string,
  userId: string,
  f: {
    status?: string;
    truckId?: string;
    mechanicId?: string;
    priority?: string;
    mine: boolean;
    search?: string;
    page: number;
    pageSize: number;
  },
) {
  const where: Prisma.WorkOrderWhereInput = {
    companyId,
    ...(f.status ? { status: f.status as never } : {}),
    ...(f.truckId ? { truckId: f.truckId } : {}),
    ...(f.priority ? { priority: f.priority as never } : {}),
    ...(f.mine ? { assignedMechanicId: userId } : f.mechanicId ? { assignedMechanicId: f.mechanicId } : {}),
    ...(f.search ? { workOrderNumber: { contains: f.search, mode: 'insensitive' } } : {}),
  };

  const [rows, total] = await Promise.all([
    prisma.workOrder.findMany({
      where,
      include: {
        truck: { select: { id: true, unitNumber: true, make: true, model: true, status: true } },
        defect: true,
        mechanic: { select: { id: true, firstName: true, lastName: true } },
        parts: true,
      },
      orderBy: [{ createdAt: 'desc' }],
      skip: (f.page - 1) * f.pageSize,
      take: f.pageSize,
    }),
    prisma.workOrder.count({ where }),
  ]);

  // Most urgent first, so a critical defect is never buried.
  rows.sort((a, b) => PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority]);
  return { rows, total };
}

export async function getWorkOrder(companyId: string, id: string) {
  const wo = await prisma.workOrder.findFirst({
    where: { id, companyId },
    include: {
      truck: true,
      defect: true,
      parts: true,
      files: true,
      mechanic: { select: { id: true, firstName: true, lastName: true } },
      dvir: {
        include: {
          items: { orderBy: { position: 'asc' } },
          driver: { select: { id: true, firstName: true, lastName: true } },
        },
      },
    },
  });
  if (!wo) throw Errors.notFound('Work order');
  return wo;
}

export async function createWorkOrder(
  actor: Actor,
  data: { truckId: string; description: string; priority: string; assignedMechanicId?: string },
) {
  const truck = await prisma.truck.findFirst({
    where: { id: data.truckId, companyId: actor.companyId },
  });
  if (!truck) throw Errors.notFound('Truck');

  return prisma.$transaction(async (tx) => {
    const workOrderNumber = await nextNumber(tx, actor.companyId, 'WO');
    const wo = await tx.workOrder.create({
      data: {
        companyId: actor.companyId,
        workOrderNumber,
        truckId: data.truckId,
        createdById: actor.id,
        description: data.description,
        priority: data.priority as never,
        assignedMechanicId: data.assignedMechanicId ?? null,
        status: data.assignedMechanicId ? 'ASSIGNED' : 'OPEN',
      },
    });
    await tx.truckEvent.create({
      data: {
        companyId: actor.companyId,
        truckId: data.truckId,
        type: 'WORK_ORDER_CREATED',
        message: `Work order ${workOrderNumber} created`,
        actorId: actor.id,
      },
    });
    await recordAudit(
      {
        companyId: actor.companyId,
        actorId: actor.id,
        action: AuditAction.WORK_ORDER_CREATED,
        objectType: 'WorkOrder',
        objectId: wo.id,
        ip: actor.ip,
      },
      tx,
    );
    return wo;
  });
}

/** A mechanic taking the job: claim (self) or assign (manager). */
export async function claimWorkOrder(actor: Actor, id: string, mechanicId: string) {
  const wo = await getWorkOrder(actor.companyId, id);
  if (wo.status === 'COMPLETED' || wo.status === 'CLOSED') {
    throw Errors.conflict('WORK_ORDER_CLOSED', 'This work order is already finished.');
  }
  if (wo.assignedMechanicId && wo.assignedMechanicId !== mechanicId) {
    throw Errors.conflict('ALREADY_CLAIMED', 'Another mechanic is already working on this job.');
  }

  const mechanic = await prisma.user.findFirst({
    where: { id: mechanicId, companyId: actor.companyId, status: 'ACTIVE' },
  });
  if (!mechanic) throw Errors.notFound('Mechanic');

  return prisma.$transaction(async (tx) => {
    const updated = await tx.workOrder.update({
      where: { id },
      data: { assignedMechanicId: mechanicId, status: 'IN_PROGRESS' },
    });
    if (wo.defectId) {
      await tx.defect.update({ where: { id: wo.defectId }, data: { status: 'IN_PROGRESS' } });
    }
    if (wo.dvirId) {
      await tx.dvir.update({ where: { id: wo.dvirId }, data: { status: 'IN_REPAIR' } });
    }
    await tx.truck.update({ where: { id: wo.truckId }, data: { status: 'IN_REPAIR' } });
    await tx.truckEvent.create({
      data: {
        companyId: actor.companyId,
        truckId: wo.truckId,
        type: 'WORK_ORDER_ASSIGNED',
        message: `${wo.workOrderNumber} assigned to ${mechanic.firstName} ${mechanic.lastName}`,
        actorId: actor.id,
      },
    });
    await recordAudit(
      {
        companyId: actor.companyId,
        actorId: actor.id,
        action: AuditAction.WORK_ORDER_ASSIGNED,
        objectType: 'WorkOrder',
        objectId: id,
        ip: actor.ip,
        metadata: { mechanicId },
      },
      tx,
    );
    await notify(
      {
        companyId: actor.companyId,
        userIds: [mechanicId],
        type: NotificationType.WORK_ORDER_ASSIGNED,
        title: `Work order ${wo.workOrderNumber} assigned`,
        body: `${wo.truck.unitNumber}: ${wo.description}`,
        data: { workOrderId: id },
      },
      tx,
    );
    return updated;
  });
}

export async function updateWorkOrder(
  actor: Actor,
  id: string,
  data: {
    repairNotes?: string;
    laborHours?: number;
    status?: 'IN_PROGRESS' | 'WAITING_FOR_PARTS';
    parts?: { name: string; partNumber?: string; quantity: number; unitCost?: number }[];
  },
) {
  const wo = await getWorkOrder(actor.companyId, id);
  assertMechanicOwns(wo, actor.id);
  if (wo.status === 'COMPLETED' || wo.status === 'CLOSED') {
    throw Errors.conflict('WORK_ORDER_CLOSED', 'This work order is already finished.');
  }

  return prisma.$transaction(async (tx) => {
    if (data.parts) {
      await tx.workOrderPart.deleteMany({ where: { workOrderId: id } });
      if (data.parts.length > 0) {
        await tx.workOrderPart.createMany({
          data: data.parts.map((p) => ({ ...p, workOrderId: id })),
        });
      }
    }
    const updated = await tx.workOrder.update({
      where: { id },
      data: {
        repairNotes: data.repairNotes ?? wo.repairNotes,
        laborHours: data.laborHours ?? wo.laborHours,
        status: data.status ?? wo.status,
      },
      include: { parts: true },
    });
    if (data.status === 'WAITING_FOR_PARTS') {
      await tx.truck.update({ where: { id: wo.truckId }, data: { status: 'WAITING_FOR_PARTS' } });
      if (wo.defectId) {
        await tx.defect.update({
          where: { id: wo.defectId },
          data: { status: 'WAITING_FOR_PARTS' },
        });
      }
    }
    await recordAudit(
      {
        companyId: actor.companyId,
        actorId: actor.id,
        action: AuditAction.WORK_ORDER_UPDATED,
        objectType: 'WorkOrder',
        objectId: id,
        ip: actor.ip,
      },
      tx,
    );
    return updated;
  });
}

function assertMechanicOwns(wo: { assignedMechanicId: string | null }, userId: string) {
  if (wo.assignedMechanicId && wo.assignedMechanicId !== userId) {
    throw Errors.forbidden('This work order is assigned to another mechanic.');
  }
}

/**
 * Completing a repair does NOT release the truck: it moves the job to
 * WAITING_FOR_APPROVAL so the configured manager review still happens.
 */
export async function completeWorkOrder(
  actor: Actor,
  id: string,
  data: {
    repairNotes: string;
    laborHours: number;
    parts: { name: string; partNumber?: string; quantity: number; unitCost?: number }[];
    fileIds: string[];
  },
) {
  const wo = await getWorkOrder(actor.companyId, id);
  assertMechanicOwns(wo, actor.id);
  if (wo.status === 'COMPLETED' || wo.status === 'CLOSED') {
    throw Errors.conflict('WORK_ORDER_CLOSED', 'This work order is already finished.');
  }

  return prisma.$transaction(async (tx) => {
    if (data.parts.length > 0) {
      await tx.workOrderPart.deleteMany({ where: { workOrderId: id } });
      await tx.workOrderPart.createMany({
        data: data.parts.map((p) => ({ ...p, workOrderId: id })),
      });
    }
    if (data.fileIds.length > 0) {
      await tx.fileObject.updateMany({
        where: { id: { in: data.fileIds }, companyId: actor.companyId },
        data: { workOrderId: id },
      });
    }

    const updated = await tx.workOrder.update({
      where: { id },
      data: {
        repairNotes: data.repairNotes,
        laborHours: data.laborHours,
        status: 'WAITING_FOR_APPROVAL',
        completedAt: new Date(),
      },
      include: { parts: true },
    });

    if (wo.defectId) {
      await tx.defect.update({ where: { id: wo.defectId }, data: { status: 'COMPLETED' } });
    }
    await tx.truck.update({
      where: { id: wo.truckId },
      data: { status: 'READY_FOR_RELEASE', statusReason: null },
    });
    await tx.truckEvent.create({
      data: {
        companyId: actor.companyId,
        truckId: wo.truckId,
        type: 'REPAIR_COMPLETED',
        message: `${wo.workOrderNumber} repair completed — awaiting manager review`,
        actorId: actor.id,
      },
    });
    await recordAudit(
      {
        companyId: actor.companyId,
        actorId: actor.id,
        action: AuditAction.WORK_ORDER_COMPLETED,
        objectType: 'WorkOrder',
        objectId: id,
        ip: actor.ip,
        metadata: { laborHours: data.laborHours, parts: data.parts.length },
      },
      tx,
    );

    const managers = await recipientsByRole(actor.companyId, [ROLE_KEYS.COMPANY_MANAGER], tx);
    await notify(
      {
        companyId: actor.companyId,
        userIds: managers,
        type: NotificationType.MANAGER_APPROVAL,
        title: `Repair ready for review — ${wo.truck.unitNumber}`,
        body: `${wo.workOrderNumber} is complete and waiting for your approval.`,
        data: { workOrderId: id, truckId: wo.truckId },
      },
      tx,
    );

    return updated;
  });
}

/** Manager approval — the only path that returns a truck to service. */
export async function approveWorkOrder(
  actor: Actor,
  id: string,
  opts: { releaseTruck: boolean; notes?: string },
) {
  const wo = await getWorkOrder(actor.companyId, id);
  if (wo.status !== 'WAITING_FOR_APPROVAL') {
    throw Errors.conflict(
      'NOT_AWAITING_APPROVAL',
      'This work order is not waiting for approval.',
    );
  }

  return prisma.$transaction(async (tx) => {
    const updated = await tx.workOrder.update({
      where: { id },
      data: {
        status: opts.releaseTruck ? 'CLOSED' : 'COMPLETED',
        approvedAt: new Date(),
        approvedById: actor.id,
      },
    });
    if (wo.defectId) {
      await tx.defect.update({
        where: { id: wo.defectId },
        data: { status: opts.releaseTruck ? 'CLOSED' : 'VERIFIED' },
      });
    }
    if (wo.dvirId) {
      await tx.dvir.update({
        where: { id: wo.dvirId },
        data: { status: opts.releaseTruck ? 'RELEASED' : 'COMPLETED' },
      });
    }

    if (opts.releaseTruck) {
      // Only release if this truck has no other open work.
      const outstanding = await tx.workOrder.count({
        where: {
          truckId: wo.truckId,
          id: { not: id },
          status: { in: ['OPEN', 'ASSIGNED', 'IN_PROGRESS', 'WAITING_FOR_PARTS', 'WAITING_FOR_APPROVAL'] },
        },
      });
      await tx.truck.update({
        where: { id: wo.truckId },
        data: {
          status: outstanding > 0 ? 'IN_REPAIR' : 'IN_SERVICE',
          statusReason: outstanding > 0 ? 'Other work orders still open' : null,
        },
      });
      await tx.truckEvent.create({
        data: {
          companyId: actor.companyId,
          truckId: wo.truckId,
          type: 'TRUCK_RELEASED',
          message:
            outstanding > 0
              ? `${wo.workOrderNumber} approved — truck still has open work`
              : `${wo.workOrderNumber} approved — truck released to service`,
          actorId: actor.id,
        },
      });
      await recordAudit(
        {
          companyId: actor.companyId,
          actorId: actor.id,
          action: AuditAction.TRUCK_RELEASED,
          objectType: 'Truck',
          objectId: wo.truckId,
          ip: actor.ip,
        },
        tx,
      );
    }

    await recordAudit(
      {
        companyId: actor.companyId,
        actorId: actor.id,
        action: AuditAction.WORK_ORDER_APPROVED,
        objectType: 'WorkOrder',
        objectId: id,
        ip: actor.ip,
        metadata: { released: opts.releaseTruck },
      },
      tx,
    );

    // The driver who reported it, and the mechanic who fixed it, both hear back.
    const recipients = new Set<string>();
    if (wo.dvir?.driverId) recipients.add(wo.dvir.driverId);
    if (wo.assignedMechanicId) recipients.add(wo.assignedMechanicId);
    await notify(
      {
        companyId: actor.companyId,
        userIds: [...recipients],
        type: opts.releaseTruck ? NotificationType.TRUCK_RELEASED : NotificationType.REPAIR_COMPLETED,
        title: 'Vehicle repair completed',
        body: `Your reported issue for ${wo.truck.unitNumber} has been repaired${
          opts.releaseTruck ? ' and the truck is released for service.' : '.'
        }`,
        data: { workOrderId: id, truckId: wo.truckId },
      },
      tx,
    );

    return updated;
  });
}

/** Manager sends the job back to the shop instead of approving it. */
export async function returnWorkOrder(actor: Actor, id: string, reason: string) {
  const wo = await getWorkOrder(actor.companyId, id);
  if (wo.status !== 'WAITING_FOR_APPROVAL') {
    throw Errors.conflict('NOT_AWAITING_APPROVAL', 'This work order is not waiting for approval.');
  }

  return prisma.$transaction(async (tx) => {
    const updated = await tx.workOrder.update({
      where: { id },
      data: { status: 'IN_PROGRESS', completedAt: null },
    });
    if (wo.defectId) {
      await tx.defect.update({ where: { id: wo.defectId }, data: { status: 'IN_PROGRESS' } });
    }
    await tx.truck.update({
      where: { id: wo.truckId },
      data: { status: 'IN_REPAIR', statusReason: reason },
    });
    await tx.truckEvent.create({
      data: {
        companyId: actor.companyId,
        truckId: wo.truckId,
        type: 'WORK_ORDER_RETURNED',
        message: `${wo.workOrderNumber} returned to shop: ${reason}`,
        actorId: actor.id,
      },
    });
    await recordAudit(
      {
        companyId: actor.companyId,
        actorId: actor.id,
        action: AuditAction.WORK_ORDER_RETURNED,
        objectType: 'WorkOrder',
        objectId: id,
        ip: actor.ip,
        metadata: { reason },
      },
      tx,
    );
    if (wo.assignedMechanicId) {
      await notify(
        {
          companyId: actor.companyId,
          userIds: [wo.assignedMechanicId],
          type: NotificationType.WORK_ORDER_ASSIGNED,
          title: `Work order ${wo.workOrderNumber} returned`,
          body: reason,
          data: { workOrderId: id },
        },
        tx,
      );
    }
    return updated;
  });
}
