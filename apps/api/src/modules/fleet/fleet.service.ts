import type { Prisma, TruckStatus } from '@prisma/client';
import { prisma } from '../../lib/prisma.js';
import { Errors } from '../../lib/errors.js';
import { AuditAction, recordAudit } from '../audit/audit.service.js';

export interface ListTruckParams {
  companyId: string;
  status?: TruckStatus;
  search?: string;
  page: number;
  pageSize: number;
  includeInactive?: boolean;
}

/**
 * Out-of-service trucks always sort first so a manager sees what is
 * grounded before anything else.
 */
const STATUS_PRIORITY: TruckStatus[] = [
  'OUT_OF_SERVICE',
  'WAITING_FOR_PARTS',
  'IN_REPAIR',
  'NEEDS_REVIEW',
  'READY_FOR_RELEASE',
  'IN_SERVICE',
];

export async function listTrucks(params: ListTruckParams) {
  const where: Prisma.TruckWhereInput = {
    companyId: params.companyId,
    ...(params.includeInactive ? {} : { isActive: true }),
    ...(params.status ? { status: params.status } : {}),
    ...(params.search
      ? {
          OR: [
            { unitNumber: { contains: params.search, mode: 'insensitive' } },
            { vin: { contains: params.search, mode: 'insensitive' } },
            { licensePlate: { contains: params.search, mode: 'insensitive' } },
          ],
        }
      : {}),
  };

  const [rows, total] = await Promise.all([
    prisma.truck.findMany({
      where,
      include: {
        assignments: {
          where: { unassignedAt: null },
          include: { driver: { select: { id: true, firstName: true, lastName: true } } },
        },
      },
      skip: (params.page - 1) * params.pageSize,
      take: params.pageSize,
      orderBy: { unitNumber: 'asc' },
    }),
    prisma.truck.count({ where }),
  ]);

  const sorted = rows.sort(
    (a, b) => STATUS_PRIORITY.indexOf(a.status) - STATUS_PRIORITY.indexOf(b.status),
  );
  return { rows: sorted, total };
}

/** Loads a truck, refusing anything outside the caller's company. */
export async function getTruck(companyId: string, truckId: string) {
  const truck = await prisma.truck.findFirst({
    where: { id: truckId, companyId },
    include: {
      assignments: {
        where: { unassignedAt: null },
        include: { driver: { select: { id: true, firstName: true, lastName: true } } },
      },
    },
  });
  if (!truck) throw Errors.notFound('Truck');
  return truck;
}

export async function createTruck(
  companyId: string,
  actorId: string,
  data: {
    unitNumber: string;
    vin?: string;
    make?: string;
    model?: string;
    year?: number;
    licensePlate?: string;
    odometer?: number;
  },
) {
  const existing = await prisma.truck.findFirst({
    where: { companyId, unitNumber: data.unitNumber },
  });
  if (existing) {
    throw Errors.conflict('TRUCK_EXISTS', `Unit ${data.unitNumber} already exists in this fleet.`);
  }

  const truck = await prisma.truck.create({ data: { ...data, companyId } });
  await recordAudit({
    companyId,
    actorId,
    action: AuditAction.TRUCK_CREATED,
    objectType: 'Truck',
    objectId: truck.id,
    metadata: { unitNumber: truck.unitNumber },
  });
  return truck;
}

export async function updateTruck(
  companyId: string,
  actorId: string,
  truckId: string,
  data: Prisma.TruckUpdateInput,
) {
  await getTruck(companyId, truckId);
  const truck = await prisma.truck.update({ where: { id: truckId }, data });
  await recordAudit({
    companyId,
    actorId,
    action: AuditAction.TRUCK_UPDATED,
    objectType: 'Truck',
    objectId: truckId,
    metadata: { fields: Object.keys(data) },
  });
  return truck;
}

/** Deactivation keeps every historical record; nothing is destroyed. */
export async function archiveTruck(companyId: string, actorId: string, truckId: string) {
  await getTruck(companyId, truckId);
  const truck = await prisma.truck.update({
    where: { id: truckId },
    data: { isActive: false },
  });
  await recordAudit({
    companyId,
    actorId,
    action: AuditAction.TRUCK_ARCHIVED,
    objectType: 'Truck',
    objectId: truckId,
  });
  return truck;
}

export async function assignDriver(
  companyId: string,
  actorId: string,
  truckId: string,
  driverId: string,
) {
  await getTruck(companyId, truckId);
  const driver = await prisma.user.findFirst({
    where: { id: driverId, companyId, status: 'ACTIVE' },
  });
  if (!driver) throw Errors.notFound('Driver');

  return prisma.$transaction(async (tx) => {
    await tx.driverTruckAssignment.updateMany({
      where: { truckId, unassignedAt: null },
      data: { unassignedAt: new Date() },
    });
    const assignment = await tx.driverTruckAssignment.create({
      data: { companyId, truckId, driverId },
    });
    await tx.truckEvent.create({
      data: {
        companyId,
        truckId,
        type: 'DRIVER_ASSIGNED',
        message: `Assigned to ${driver.firstName} ${driver.lastName}`,
        actorId,
      },
    });
    await recordAudit(
      {
        companyId,
        actorId,
        action: AuditAction.DRIVER_ASSIGNED,
        objectType: 'Truck',
        objectId: truckId,
        metadata: { driverId },
      },
      tx,
    );
    return assignment;
  });
}

/** Trucks currently assigned to a driver. */
export async function trucksForDriver(companyId: string, driverId: string) {
  const assignments = await prisma.driverTruckAssignment.findMany({
    where: { companyId, driverId, unassignedAt: null },
    include: { truck: true },
  });
  return assignments.map((a) => a.truck).filter((t) => t.isActive);
}

export async function setTruckStatus(
  companyId: string,
  actorId: string,
  truckId: string,
  status: TruckStatus,
  reason?: string,
) {
  await getTruck(companyId, truckId);
  return prisma.$transaction(async (tx) => {
    const truck = await tx.truck.update({
      where: { id: truckId },
      data: { status, statusReason: reason ?? null },
    });
    await tx.truckEvent.create({
      data: {
        companyId,
        truckId,
        type: 'STATUS_CHANGED',
        message: `Status changed to ${status.replace(/_/g, ' ').toLowerCase()}`,
        actorId,
        metadata: { status, reason } as never,
      },
    });
    await recordAudit(
      {
        companyId,
        actorId,
        action: AuditAction.TRUCK_STATUS_CHANGED,
        objectType: 'Truck',
        objectId: truckId,
        metadata: { status, reason },
      },
      tx,
    );
    return truck;
  });
}
