import { db as defaultDb, type DvirDb } from '../db';
import type { Inspection, Signature } from '@/domain/types';
import {
  buildTicket,
  finalizeInspection,
  validateDraft,
  type DraftError,
  type InspectionDraft,
} from '@/domain/inspection';
import { newId, now } from '@/lib/id';

export class DraftValidationError extends Error {
  constructor(public readonly errors: DraftError[]) {
    super(errors.map((e) => e.message).join(' '));
    this.name = 'DraftValidationError';
  }
}

/**
 * Submit a DVIR: the one write that spans three tables, so it runs as ONE
 * transaction. Either the inspection, its ticket (when defects were found) and
 * the vehicle's odometer all land, or none do — a ticket without its report,
 * or a report whose ticketId points nowhere, is unrecoverable data corruption
 * in an app with no server to reconcile against.
 */
export async function submit(
  draft: InspectionDraft,
  signature: Signature,
  database: DvirDb = defaultDb,
): Promise<Inspection> {
  const errors = validateDraft(draft, signature.name);
  if (errors.length > 0) throw new DraftValidationError(errors);

  const at = now();
  const inspection = finalizeInspection(draft, signature, newId(), at);
  const ticket = buildTicket(inspection, newId(), at);
  const sealed: Inspection = ticket ? { ...inspection, ticketId: ticket.id } : inspection;

  await database.transaction(
    'rw',
    database.inspections,
    database.tickets,
    database.vehicles,
    async () => {
      await database.inspections.put(sealed);
      if (ticket) await database.tickets.put(ticket);

      if (sealed.odometer !== undefined) {
        const vehicle = await database.vehicles.get(sealed.vehicleId);
        // Odometers only go forward; an older reading from a backdated report
        // must not roll the vehicle back.
        if (vehicle && (vehicle.odometer ?? 0) < sealed.odometer) {
          await database.vehicles.put({ ...vehicle, odometer: sealed.odometer, updatedAt: at });
        }
      }
    },
  );

  return sealed;
}

export async function get(
  id: string,
  database: DvirDb = defaultDb,
): Promise<Inspection | undefined> {
  return database.inspections.get(id);
}

export async function listRecent(
  limit = 50,
  database: DvirDb = defaultDb,
): Promise<Inspection[]> {
  return database.inspections.orderBy('createdAt').reverse().limit(limit).toArray();
}

export async function forVehicle(
  vehicleId: string,
  database: DvirDb = defaultDb,
): Promise<Inspection[]> {
  const rows = await database.inspections.where('vehicleId').equals(vehicleId).sortBy('date');
  return rows.reverse();
}
