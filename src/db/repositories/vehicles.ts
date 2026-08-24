import { db as defaultDb, type DvirDb } from '../db';
import type { Vehicle } from '@/domain/types';
import { newId, now } from '@/lib/id';

function byUnitNumber(a: Vehicle, b: Vehicle): number {
  return a.unitNumber.localeCompare(b.unitNumber, undefined, { numeric: true });
}

export async function list(database: DvirDb = defaultDb): Promise<Vehicle[]> {
  return (await database.vehicles.toArray()).sort(byUnitNumber);
}

export async function listActive(database: DvirDb = defaultDb): Promise<Vehicle[]> {
  return (await list(database)).filter((v) => !v.archived);
}

export async function get(id: string, database: DvirDb = defaultDb): Promise<Vehicle | undefined> {
  return database.vehicles.get(id);
}

export interface VehicleInput {
  unitNumber: string;
  kind: Vehicle['kind'];
  plate?: string;
  make?: string;
  model?: string;
  year?: number;
  odometer?: number;
}

export async function create(input: VehicleInput, database: DvirDb = defaultDb): Promise<Vehicle> {
  const at = now();
  const vehicle: Vehicle = {
    id: newId(),
    ...normalize(input),
    outOfService: false,
    archived: false,
    createdAt: at,
    updatedAt: at,
  };
  await database.vehicles.put(vehicle);
  return vehicle;
}

export async function update(
  id: string,
  input: VehicleInput,
  database: DvirDb = defaultDb,
): Promise<void> {
  const existing = await database.vehicles.get(id);
  if (!existing) throw new Error('That vehicle no longer exists.');
  await database.vehicles.put({ ...existing, ...normalize(input), updatedAt: now() });
}

/**
 * Archive rather than delete: inspections and tickets reference the vehicle
 * forever, and a DVIR whose vehicle row vanished is a broken record.
 */
export async function setArchived(
  id: string,
  archived: boolean,
  database: DvirDb = defaultDb,
): Promise<void> {
  const existing = await database.vehicles.get(id);
  if (!existing) return;
  await database.vehicles.put({ ...existing, archived, updatedAt: now() });
}

function normalize(input: VehicleInput) {
  return {
    unitNumber: input.unitNumber.trim(),
    kind: input.kind,
    plate: input.plate?.trim() || undefined,
    make: input.make?.trim() || undefined,
    model: input.model?.trim() || undefined,
    year: input.year || undefined,
    odometer: input.odometer ?? undefined,
  };
}
