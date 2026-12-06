import { prisma } from '../../lib/prisma.js';
import { Errors } from '../../lib/errors.js';

/**
 * Chronological history for one truck, plus the maintenance facts a
 * manager needs at a glance. This is the record of what happened to a
 * vehicle over time and is never rewritten.
 */
export async function truckHistory(companyId: string, truckId: string) {
  const truck = await prisma.truck.findFirst({ where: { id: truckId, companyId } });
  if (!truck) throw Errors.notFound('Truck');

  const [events, openDefects, openWorkOrders, lastDvir, completedOrders] = await Promise.all([
    prisma.truckEvent.findMany({
      where: { truckId, companyId },
      orderBy: { createdAt: 'desc' },
      take: 200,
    }),
    prisma.defect.count({
      where: { truckId, companyId, status: { notIn: ['CLOSED', 'VERIFIED'] } },
    }),
    prisma.workOrder.count({
      where: {
        truckId,
        companyId,
        status: { in: ['OPEN', 'ASSIGNED', 'IN_PROGRESS', 'WAITING_FOR_PARTS', 'WAITING_FOR_APPROVAL'] },
      },
    }),
    prisma.dvir.findFirst({
      where: { truckId, companyId, status: { not: 'VOIDED' } },
      orderBy: { createdAt: 'desc' },
      include: { driver: { select: { firstName: true, lastName: true } } },
    }),
    prisma.workOrder.findMany({
      where: { truckId, companyId, status: { in: ['COMPLETED', 'CLOSED'] } },
      orderBy: { completedAt: 'desc' },
      take: 20,
      include: { parts: true },
    }),
  ]);

  const findLast = (needle: string) =>
    completedOrders.find((w) =>
      `${w.description} ${w.repairNotes ?? ''} ${w.parts.map((p) => p.name).join(' ')}`
        .toLowerCase()
        .includes(needle),
    )?.completedAt ?? null;

  return {
    truck,
    events,
    stats: {
      openDefects,
      openWorkOrders,
      currentOdometer: truck.odometer,
      lastInspection: lastDvir
        ? {
            id: lastDvir.id,
            dvirNumber: lastDvir.dvirNumber,
            submittedAt: lastDvir.submittedAt,
            driver: lastDvir.driver ? `${lastDvir.driver.firstName} ${lastDvir.driver.lastName}` : null,
          }
        : null,
      lastOilChange: findLast('oil'),
      lastTireReplacement: findLast('tire'),
      lastMajorRepair: completedOrders[0]?.completedAt ?? null,
    },
  };
}

/** Counts behind the manager fleet dashboard. */
export async function fleetSummary(companyId: string) {
  const [byStatus, openDvirs, openWorkOrders, total] = await Promise.all([
    prisma.truck.groupBy({
      by: ['status'],
      where: { companyId, isActive: true },
      _count: { _all: true },
    }),
    prisma.dvir.count({
      where: { companyId, status: { in: ['SUBMITTED', 'DEFECT_REPORTED', 'UNDER_REVIEW'] } },
    }),
    prisma.workOrder.count({
      where: {
        companyId,
        status: { in: ['OPEN', 'ASSIGNED', 'IN_PROGRESS', 'WAITING_FOR_PARTS', 'WAITING_FOR_APPROVAL'] },
      },
    }),
    prisma.truck.count({ where: { companyId, isActive: true } }),
  ]);

  const counts = Object.fromEntries(byStatus.map((r) => [r.status, r._count._all]));
  return {
    totalTrucks: total,
    inService: counts.IN_SERVICE ?? 0,
    needsReview: counts.NEEDS_REVIEW ?? 0,
    inRepair: counts.IN_REPAIR ?? 0,
    waitingForParts: counts.WAITING_FOR_PARTS ?? 0,
    outOfService: counts.OUT_OF_SERVICE ?? 0,
    readyForRelease: counts.READY_FOR_RELEASE ?? 0,
    openDvirs,
    openWorkOrders,
  };
}
