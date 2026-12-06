import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma.js';
import { Errors } from '../../lib/errors.js';
import { env } from '../../config/env.js';
import { nextNumber } from '../../lib/numbering.js';
import { AuditAction, recordAudit } from '../audit/audit.service.js';
import { NotificationType, notify, recipientsByRole } from '../notify/notify.service.js';
import { ROLE_KEYS } from '../../lib/permissions.js';
import type { z } from 'zod';
import type { submitDvirSchema } from './inspect.schema.js';

type SubmitInput = z.infer<typeof submitDvirSchema>;

export interface Actor {
  id: string;
  companyId: string;
  ip?: string | null;
}

/**
 * Creates a DVIR and, when defects are present, the defect and work-order
 * records, truck status change, notifications and audit entries — all in
 * one transaction, so a submission is never half-recorded.
 */
export async function submitDvir(actor: Actor, input: SubmitInput) {
  const truck = await prisma.truck.findFirst({
    where: { id: input.truckId, companyId: actor.companyId, isActive: true },
  });
  if (!truck) throw Errors.notFound('Truck');

  // An offline client retrying a submission must not create a duplicate.
  if (input.idempotencyKey) {
    const existing = await prisma.dvir.findFirst({
      where: { companyId: actor.companyId, idempotencyKey: input.idempotencyKey },
      include: { items: true },
    });
    if (existing) return { dvir: existing, duplicate: true as const };
  }

  const defectiveItems = input.items.filter((i) => i.result === 'DEFECTIVE');
  const isDraft = input.saveAsDraft;

  const dvir = await prisma.$transaction(async (tx) => {
    const dvirNumber = await nextNumber(tx, actor.companyId, 'DVIR');

    const created = await tx.dvir.create({
      data: {
        companyId: actor.companyId,
        dvirNumber,
        truckId: truck.id,
        driverId: actor.id,
        odometer: input.odometer,
        overallStatus: input.overallStatus,
        notes: input.notes ?? null,
        idempotencyKey: input.idempotencyKey ?? null,
        status: isDraft ? 'DRAFT' : defectiveItems.length > 0 ? 'DEFECT_REPORTED' : 'SUBMITTED',
        submittedAt: isDraft ? null : new Date(),
        items: {
          create: input.items.map((item, index) => ({
            key: item.key,
            label: item.label,
            result: item.result,
            notes: item.notes ?? null,
            position: index,
          })),
        },
      },
      include: { items: true },
    });

    if (isDraft) return created;

    // Keep the odometer on the truck moving forward only.
    if (input.odometer > truck.odometer) {
      await tx.truck.update({ where: { id: truck.id }, data: { odometer: input.odometer } });
    }

    await tx.truckEvent.create({
      data: {
        companyId: actor.companyId,
        truckId: truck.id,
        type: 'DVIR_SUBMITTED',
        message:
          defectiveItems.length > 0
            ? `DVIR ${dvirNumber} submitted — ${defectiveItems.length} defect(s) reported`
            : `DVIR ${dvirNumber} submitted — no defects`,
        actorId: actor.id,
        metadata: { dvirId: created.id } as never,
      },
    });

    await recordAudit(
      {
        companyId: actor.companyId,
        actorId: actor.id,
        action: AuditAction.DVIR_SUBMITTED,
        objectType: 'Dvir',
        objectId: created.id,
        ip: actor.ip,
        metadata: { dvirNumber, defects: defectiveItems.length },
      },
      tx,
    );

    if (defectiveItems.length === 0) {
      // A clean inspection leaves an in-service truck in service.
      return created;
    }

    // Any defect grounds the truck for review and opens work.
    const worstPriority = pickWorstPriority(defectiveItems.map((d) => d.priority ?? 'MEDIUM'));
    const outOfService = input.overallStatus === 'OUT_OF_SERVICE' || worstPriority === 'CRITICAL';

    await tx.truck.update({
      where: { id: truck.id },
      data: {
        status: outOfService ? 'OUT_OF_SERVICE' : 'NEEDS_REVIEW',
        statusReason: defectiveItems.map((d) => d.label).join(', '),
      },
    });

    for (const item of defectiveItems) {
      const defect = await tx.defect.create({
        data: {
          companyId: actor.companyId,
          dvirId: created.id,
          truckId: truck.id,
          itemKey: item.key,
          title: `${item.label} — Defective`,
          description: item.notes!,
          priority: item.priority ?? 'MEDIUM',
          status: 'OPEN',
          reportedById: actor.id,
        },
      });

      const workOrderNumber = await nextNumber(tx, actor.companyId, 'WO');
      await tx.workOrder.create({
        data: {
          companyId: actor.companyId,
          workOrderNumber,
          truckId: truck.id,
          dvirId: created.id,
          defectId: defect.id,
          createdById: actor.id,
          priority: item.priority ?? 'MEDIUM',
          status: 'OPEN',
          description: `${item.label}: ${item.notes}`,
        },
      });

      await tx.truckEvent.create({
        data: {
          companyId: actor.companyId,
          truckId: truck.id,
          type: 'WORK_ORDER_CREATED',
          message: `Work order ${workOrderNumber} created for ${item.label}`,
          actorId: actor.id,
        },
      });

      await recordAudit(
        {
          companyId: actor.companyId,
          actorId: actor.id,
          action: AuditAction.DEFECT_CREATED,
          objectType: 'Defect',
          objectId: defect.id,
          metadata: { priority: defect.priority, itemKey: defect.itemKey },
        },
        tx,
      );
    }

    const shop = await recipientsByRole(
      actor.companyId,
      [ROLE_KEYS.MECHANIC, ROLE_KEYS.COMPANY_MANAGER],
      tx,
    );
    await notify(
      {
        companyId: actor.companyId,
        userIds: shop,
        type: NotificationType.DEFECT_REPORTED,
        title: `Defect reported on ${truck.unitNumber}`,
        body: `${defectiveItems.length} defect(s) reported on ${truck.unitNumber}. A work order is waiting.`,
        data: { dvirId: created.id, truckId: truck.id },
      },
      tx,
    );

    return created;
  });

  return { dvir, duplicate: false as const };
}

function pickWorstPriority(list: string[]): string {
  const order = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'];
  return order.find((p) => list.includes(p)) ?? 'MEDIUM';
}

export async function listDvirs(
  companyId: string,
  filters: {
    status?: string;
    truckId?: string;
    driverId?: string;
    search?: string;
    page: number;
    pageSize: number;
  },
) {
  const where: Prisma.DvirWhereInput = {
    companyId,
    ...(filters.status ? { status: filters.status as never } : {}),
    ...(filters.truckId ? { truckId: filters.truckId } : {}),
    ...(filters.driverId ? { driverId: filters.driverId } : {}),
    ...(filters.search ? { dvirNumber: { contains: filters.search, mode: 'insensitive' } } : {}),
  };

  const [rows, total] = await Promise.all([
    prisma.dvir.findMany({
      where,
      include: {
        truck: { select: { id: true, unitNumber: true, make: true, model: true } },
        driver: { select: { id: true, firstName: true, lastName: true } },
        _count: { select: { defects: true } },
      },
      orderBy: { createdAt: 'desc' },
      skip: (filters.page - 1) * filters.pageSize,
      take: filters.pageSize,
    }),
    prisma.dvir.count({ where }),
  ]);
  return { rows, total };
}

export async function getDvir(companyId: string, dvirId: string) {
  const dvir = await prisma.dvir.findFirst({
    where: { id: dvirId, companyId },
    include: {
      items: { orderBy: { position: 'asc' }, include: { files: true } },
      truck: true,
      driver: { select: { id: true, firstName: true, lastName: true } },
      defects: true,
      workOrders: { select: { id: true, workOrderNumber: true, status: true, priority: true } },
    },
  });
  if (!dvir) throw Errors.notFound('DVIR');
  return dvir;
}

/**
 * A submitted DVIR may be corrected by its own driver only inside the
 * configured window; after that it is locked and only a manager action
 * (which is itself audited) can change it.
 */
export function assertEditable(dvir: {
  driverId: string;
  status: string;
  submittedAt: Date | null;
  lockedAt: Date | null;
}, userId: string) {
  if (dvir.driverId !== userId) throw Errors.forbidden('This DVIR belongs to another driver.');
  if (dvir.status === 'VOIDED') throw Errors.dvirLocked();
  if (dvir.status === 'DRAFT') return;
  if (dvir.lockedAt) throw Errors.dvirLocked();
  if (!dvir.submittedAt) return;

  const elapsedMinutes = (Date.now() - dvir.submittedAt.getTime()) / 60_000;
  if (elapsedMinutes > env.DVIR_CORRECTION_WINDOW_MINUTES) throw Errors.dvirLocked();
}

export async function voidDvir(actor: Actor, dvirId: string, reason: string) {
  const dvir = await getDvir(actor.companyId, dvirId);
  if (dvir.status === 'VOIDED') throw Errors.conflict('ALREADY_VOIDED', 'This DVIR is already void.');

  return prisma.$transaction(async (tx) => {
    const updated = await tx.dvir.update({
      where: { id: dvirId },
      data: { status: 'VOIDED', voidedAt: new Date(), voidReason: reason, lockedAt: new Date() },
    });
    await tx.truckEvent.create({
      data: {
        companyId: actor.companyId,
        truckId: dvir.truckId,
        type: 'DVIR_VOIDED',
        message: `DVIR ${dvir.dvirNumber} voided: ${reason}`,
        actorId: actor.id,
      },
    });
    await recordAudit(
      {
        companyId: actor.companyId,
        actorId: actor.id,
        action: AuditAction.DVIR_VOIDED,
        objectType: 'Dvir',
        objectId: dvirId,
        ip: actor.ip,
        metadata: { reason, previousStatus: dvir.status },
      },
      tx,
    );
    return updated;
  });
}
