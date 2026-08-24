import { db as defaultDb, type DvirDb } from '../db';
import type { DefectResolution, DefectUnit, Signature, Ticket } from '@/domain/types';
import * as domain from '@/domain/tickets';
import { now } from '@/lib/id';

/**
 * Every write here is "load → pure domain transition → put". The domain layer
 * throws on illegal transitions, and nothing is caught: a bug that certifies a
 * closed ticket must be loud, not persisted.
 */

export async function get(id: string, database: DvirDb = defaultDb): Promise<Ticket | undefined> {
  return database.tickets.get(id);
}

/** The shop's queue: out-of-service first, then oldest first. */
export async function openQueue(database: DvirDb = defaultDb): Promise<Ticket[]> {
  const open = await database.tickets.where('status').equals('open').toArray();
  return open.sort(domain.compareQueue);
}

/** Finished work, newest first. Completed (awaiting review) before closed. */
export async function history(database: DvirDb = defaultDb): Promise<Ticket[]> {
  const rows = await database.tickets.where('status').anyOf('completed', 'closed').toArray();
  return rows.sort(
    (a, b) => (b.completedAt ?? b.openedAt) - (a.completedAt ?? a.openedAt),
  );
}

async function load(id: string, database: DvirDb): Promise<Ticket> {
  const ticket = await database.tickets.get(id);
  if (!ticket) throw new Error('That ticket no longer exists.');
  return ticket;
}

export async function resolveDefect(
  id: string,
  itemId: string,
  unit: DefectUnit,
  resolution: DefectResolution | undefined,
  mechanicNote: string | undefined,
  database: DvirDb = defaultDb,
): Promise<void> {
  await database.transaction('rw', database.tickets, async () => {
    const ticket = await load(id, database);
    await database.tickets.put(domain.resolveDefect(ticket, itemId, unit, resolution, mechanicNote));
  });
}

/**
 * The out-of-service tag lives on the ticket AND mirrors onto the vehicle in
 * the same transaction, so the fleet dashboard and the queue can never
 * disagree about whether a unit may roll.
 */
export async function setOutOfService(
  id: string,
  outOfService: boolean,
  database: DvirDb = defaultDb,
): Promise<void> {
  await database.transaction('rw', database.tickets, database.vehicles, async () => {
    const ticket = await load(id, database);
    await database.tickets.put(domain.setOutOfService(ticket, outOfService));
    await mirrorVehicleFlag(ticket.vehicleId, outOfService, database);
  });
}

/** Mechanic certifies: every defect resolved, signature taken, vehicle released. */
export async function certify(
  id: string,
  signature: Signature,
  database: DvirDb = defaultDb,
): Promise<void> {
  await database.transaction('rw', database.tickets, database.vehicles, async () => {
    const ticket = await load(id, database);
    await database.tickets.put(domain.certify(ticket, signature, now()));
    await mirrorVehicleFlag(ticket.vehicleId, false, database);
  });
}

/** Driver signs off on the completed repairs; the ticket closes. */
export async function review(
  id: string,
  signature: Signature,
  database: DvirDb = defaultDb,
): Promise<void> {
  await database.transaction('rw', database.tickets, async () => {
    const ticket = await load(id, database);
    await database.tickets.put(domain.review(ticket, signature, now()));
  });
}

async function mirrorVehicleFlag(
  vehicleId: string,
  outOfService: boolean,
  database: DvirDb,
): Promise<void> {
  const vehicle = await database.vehicles.get(vehicleId);
  if (vehicle && vehicle.outOfService !== outOfService) {
    await database.vehicles.put({ ...vehicle, outOfService, updatedAt: now() });
  }
}
