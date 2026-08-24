import Dexie, { type Table } from 'dexie';
import type { Inspection, Settings, Ticket, Vehicle } from '@/domain/types';

/**
 * The schema version. Mirrored into every JSON export so a backup taken today
 * can be migrated forward by a future build.
 */
export const SCHEMA_VERSION = 1;

export class DvirDb extends Dexie {
  vehicles!: Table<Vehicle, string>;
  inspections!: Table<Inspection, string>;
  tickets!: Table<Ticket, string>;
  settings!: Table<Settings, string>;

  constructor(name = 'dvir') {
    super(name);

    // ------------------------------------------------------------------
    // Version 1.
    //
    // NEVER edit a shipped version() block — Dexie replays the chain from
    // whatever version the user's browser is on. Schema changes go in a new
    // version(n) block with its own .upgrade().
    //
    // Index notes:
    //   [vehicleId+date]    one vehicle's inspection history in date order —
    //                       the vehicle detail and "last inspected" queries.
    //   [status+openedAt]   the two ticket screens: the open queue reads
    //                       status 'open' oldest-first, history reads
    //                       completed/closed newest-first. Defects live
    //                       embedded on their inspection/ticket rows, so
    //                       there is no defects table to index.
    // ------------------------------------------------------------------
    this.version(1).stores({
      vehicles: 'id, unitNumber, kind, archived, outOfService',
      inspections: 'id, vehicleId, date, condition, createdAt, [vehicleId+date]',
      tickets: 'id, inspectionId, vehicleId, status, openedAt, [status+openedAt]',
      settings: 'id',
    });
  }
}

export const db = new DvirDb();

/** Wipe every store. Used by "replace" restore and by tests. */
export async function clearAllData(target: DvirDb = db): Promise<void> {
  await target.transaction('rw', target.tables, async () => {
    await Promise.all(target.tables.map((t) => t.clear()));
  });
}
