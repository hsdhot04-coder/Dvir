import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '@/db/db';
import * as vehiclesRepo from '@/db/repositories/vehicles';
import * as inspectionsRepo from '@/db/repositories/inspections';
import * as ticketsRepo from '@/db/repositories/tickets';
import * as settingsRepo from '@/db/repositories/settings';
import { fleetSummary } from '@/domain/fleet';

/**
 * All data hooks go through Dexie's useLiveQuery.
 *
 * There is no server, so IndexedDB *is* the store: any write anywhere in the app
 * re-runs the queries that touched the affected tables and every mounted screen
 * updates. Submitting a DVIR on the driver tab makes the ticket appear on the
 * mechanic tab with no cache layer in between.
 */

export function useSettings() {
  return useLiveQuery(() => settingsRepo.get(), [], undefined);
}

export function useVehicles() {
  return useLiveQuery(() => vehiclesRepo.list(), [], undefined);
}

export function useActiveVehicles() {
  return useLiveQuery(() => vehiclesRepo.listActive(), [], undefined);
}

export function useVehicle(id: string | undefined) {
  return useLiveQuery(
    () => (id ? vehiclesRepo.get(id) : Promise.resolve(undefined)),
    [id],
    undefined,
  );
}

export function useInspections(limit = 50) {
  return useLiveQuery(() => inspectionsRepo.listRecent(limit), [limit], undefined);
}

export function useInspection(id: string | undefined) {
  return useLiveQuery(
    () => (id ? inspectionsRepo.get(id) : Promise.resolve(undefined)),
    [id],
    undefined,
  );
}

export function useOpenTickets() {
  return useLiveQuery(() => ticketsRepo.openQueue(), [], undefined);
}

export function useTicketHistory() {
  return useLiveQuery(() => ticketsRepo.history(), [], undefined);
}

export function useTicket(id: string | undefined) {
  return useLiveQuery(
    () => (id ? ticketsRepo.get(id) : Promise.resolve(undefined)),
    [id],
    undefined,
  );
}

export function useFleetSummary() {
  return useLiveQuery(
    async () => {
      const [vehicles, tickets] = await Promise.all([db.vehicles.toArray(), db.tickets.toArray()]);
      return fleetSummary(vehicles, tickets);
    },
    [],
    undefined,
  );
}

export function useInspectionCount() {
  return useLiveQuery(() => db.inspections.count(), [], undefined);
}
