import type { Settings, Vehicle } from '@/domain/types';
import { SCHEMA_VERSION, type DvirDb, db as defaultDb } from './db';
import { now } from '@/lib/id';

/**
 * Seeded vehicles use stable, well-known ids so demo data, e2e tests and
 * restored backups line up across devices. The ids are deterministic
 * UUIDv4-shaped strings, not random.
 */
export function seedId(n: number): string {
  return `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
}

export const SEED_VEHICLES: Array<
  Pick<Vehicle, 'id' | 'unitNumber' | 'kind' | 'plate' | 'make' | 'model' | 'year' | 'odometer'>
> = [
  {
    id: seedId(101),
    unitNumber: '101',
    kind: 'tractor',
    plate: 'TRK-0101',
    make: 'Freightliner',
    model: 'Cascadia',
    year: 2022,
    odometer: 182_400,
  },
  {
    id: seedId(102),
    unitNumber: '102',
    kind: 'tractor',
    plate: 'TRK-0102',
    make: 'Kenworth',
    model: 'T680',
    year: 2020,
    odometer: 415_950,
  },
  {
    id: seedId(210),
    unitNumber: '210',
    kind: 'straight-truck',
    plate: 'TRK-0210',
    make: 'International',
    model: 'MV',
    year: 2021,
    odometer: 96_300,
  },
  {
    id: seedId(51),
    unitNumber: 'TRL-51',
    kind: 'trailer',
    plate: 'TRL-0051',
    make: 'Great Dane',
    model: 'Everest',
    year: 2019,
  },
  {
    id: seedId(52),
    unitNumber: 'TRL-52',
    kind: 'trailer',
    plate: 'TRL-0052',
    make: 'Utility',
    model: '3000R',
    year: 2023,
  },
];

export function buildSeedVehicles(timestamp = now()): Vehicle[] {
  return SEED_VEHICLES.map((v) => ({
    ...v,
    outOfService: false,
    archived: false,
    createdAt: timestamp,
    updatedAt: timestamp,
  }));
}

export function buildDefaultSettings(timestamp = now()): Settings {
  return {
    id: 'singleton',
    schemaVersion: SCHEMA_VERSION,
    driverName: '',
    mechanicName: '',
    theme: 'system',
    exportReminderDays: 30,
    updatedAt: timestamp,
  };
}

/**
 * Idempotent bootstrap. Safe to call on every app start: it only fills in what
 * is missing, so a restored backup is never overwritten. The sample fleet only
 * appears on a database that has never held a vehicle.
 */
export async function ensureSeeded(database: DvirDb = defaultDb): Promise<void> {
  const timestamp = now();

  await database.transaction('rw', database.vehicles, database.settings, async () => {
    const settings = await database.settings.get('singleton');
    if (!settings) {
      await database.settings.put(buildDefaultSettings(timestamp));
    }

    const vehicleCount = await database.vehicles.count();
    if (vehicleCount === 0) {
      await database.vehicles.bulkPut(buildSeedVehicles(timestamp));
    }
  });
}
