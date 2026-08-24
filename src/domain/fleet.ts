import type { Inspection, Ticket, Vehicle } from './types';

/**
 * Fleet roll-ups for the dashboard. Pure functions over full table snapshots —
 * at the fleet sizes this app is for (a handful of units), recomputing from
 * arrays on every change is cheaper than maintaining any denormalized state.
 */

export type VehicleStatus = 'ok' | 'defects-open' | 'out-of-service';

/** Out-of-service wins over merely having open defects. */
export function vehicleStatus(vehicle: Vehicle, tickets: Ticket[]): VehicleStatus {
  const open = tickets.filter(
    (t) => t.status === 'open' && (t.vehicleId === vehicle.id || t.trailerId === vehicle.id),
  );
  if (vehicle.outOfService || open.some((t) => t.outOfService)) return 'out-of-service';
  return open.length > 0 ? 'defects-open' : 'ok';
}

export interface FleetSummary {
  ok: number;
  defectsOpen: number;
  outOfService: number;
  openTickets: number;
  /** Completed tickets waiting on the driver's review signature. */
  awaitingReview: Ticket[];
  /** Per-vehicle status for the fleet list, active vehicles only. */
  statuses: Array<{ vehicle: Vehicle; status: VehicleStatus }>;
}

export function fleetSummary(vehicles: Vehicle[], tickets: Ticket[]): FleetSummary {
  const active = vehicles.filter((v) => !v.archived);
  const statuses = active.map((vehicle) => ({ vehicle, status: vehicleStatus(vehicle, tickets) }));

  return {
    ok: statuses.filter((s) => s.status === 'ok').length,
    defectsOpen: statuses.filter((s) => s.status === 'defects-open').length,
    outOfService: statuses.filter((s) => s.status === 'out-of-service').length,
    openTickets: tickets.filter((t) => t.status === 'open').length,
    awaitingReview: tickets
      .filter((t) => t.status === 'completed')
      .sort((a, b) => (a.completedAt ?? 0) - (b.completedAt ?? 0)),
    statuses,
  };
}

/** "Tractor 101" / "Trailer TRL-51" — the one way a unit is named in the UI. */
export function vehicleLabel(vehicle: Vehicle | undefined): string {
  if (!vehicle) return 'Unknown unit';
  const kind =
    vehicle.kind === 'tractor' ? 'Tractor' : vehicle.kind === 'trailer' ? 'Trailer' : 'Truck';
  return `${kind} ${vehicle.unitNumber}`;
}

/** Most recent inspection per vehicle id, for "last inspected" hints. */
export function lastInspectionByVehicle(inspections: Inspection[]): Map<string, Inspection> {
  const out = new Map<string, Inspection>();
  for (const inspection of inspections) {
    const prev = out.get(inspection.vehicleId);
    if (!prev || inspection.createdAt > prev.createdAt) out.set(inspection.vehicleId, inspection);
  }
  return out;
}
