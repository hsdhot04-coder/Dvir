import { describe, expect, it } from 'vitest';
import { fleetSummary, lastInspectionByVehicle, vehicleStatus } from './fleet';
import { makeInspection, makeTicket, makeVehicle, T0 } from '@/test/factories';

describe('vehicleStatus', () => {
  it('is ok with no open tickets', () => {
    const vehicle = makeVehicle();
    expect(vehicleStatus(vehicle, [])).toBe('ok');
    // Closed history does not count against the unit.
    expect(vehicleStatus(vehicle, [makeTicket({ vehicleId: vehicle.id, status: 'closed' })])).toBe('ok');
  });

  it('reports open defects, with out-of-service winning', () => {
    const vehicle = makeVehicle();
    const open = makeTicket({ vehicleId: vehicle.id });
    expect(vehicleStatus(vehicle, [open])).toBe('defects-open');
    expect(vehicleStatus(vehicle, [{ ...open, outOfService: true }])).toBe('out-of-service');
    expect(vehicleStatus({ ...vehicle, outOfService: true }, [])).toBe('out-of-service');
  });

  it('counts a ticket against an attached trailer too', () => {
    const trailer = makeVehicle({ kind: 'trailer' });
    const combo = makeTicket({ vehicleId: 'someone-else', trailerId: trailer.id });
    expect(vehicleStatus(trailer, [combo])).toBe('defects-open');
  });

  it('a completed ticket no longer holds the vehicle', () => {
    const vehicle = makeVehicle();
    expect(vehicleStatus(vehicle, [makeTicket({ vehicleId: vehicle.id, status: 'completed' })])).toBe('ok');
  });
});

describe('fleetSummary', () => {
  it('counts statuses, excludes archived units and lists reviews oldest-first', () => {
    const ok = makeVehicle({ unitNumber: '101' });
    const bad = makeVehicle({ unitNumber: '102' });
    const oos = makeVehicle({ unitNumber: '210' });
    const gone = makeVehicle({ unitNumber: 'OLD', archived: true });

    const tickets = [
      makeTicket({ vehicleId: bad.id }),
      makeTicket({ vehicleId: oos.id, outOfService: true }),
      makeTicket({ vehicleId: ok.id, status: 'completed', completedAt: T0 + 200 }),
      makeTicket({ vehicleId: bad.id, status: 'completed', completedAt: T0 + 100 }),
    ];

    const summary = fleetSummary([ok, bad, oos, gone], tickets);
    expect(summary.ok).toBe(1);
    expect(summary.defectsOpen).toBe(1);
    expect(summary.outOfService).toBe(1);
    expect(summary.openTickets).toBe(2);
    expect(summary.awaitingReview.map((t) => t.completedAt)).toEqual([T0 + 100, T0 + 200]);
    expect(summary.statuses.some((s) => s.vehicle.id === gone.id)).toBe(false);
  });
});

describe('lastInspectionByVehicle', () => {
  it('keeps only the newest report per vehicle', () => {
    const older = makeInspection({ vehicleId: 'veh-a', createdAt: T0 });
    const newer = makeInspection({ vehicleId: 'veh-a', createdAt: T0 + 100 });
    const other = makeInspection({ vehicleId: 'veh-b', createdAt: T0 });
    const map = lastInspectionByVehicle([older, newer, other]);
    expect(map.get('veh-a')).toBe(newer);
    expect(map.get('veh-b')).toBe(other);
  });
});
