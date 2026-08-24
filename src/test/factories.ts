import type {
  Inspection,
  InspectionDefect,
  Signature,
  Ticket,
  TicketDefect,
  Vehicle,
} from '@/domain/types';
import type { InspectionDraft } from '@/domain/inspection';

/** Deterministic timestamps so test snapshots never depend on the wall clock. */
export const T0 = 1_700_000_000_000;

let counter = 0;
export function testId(prefix = 'id'): string {
  return `${prefix}-${++counter}`;
}

export function makeVehicle(overrides: Partial<Vehicle> = {}): Vehicle {
  return {
    id: testId('veh'),
    unitNumber: '101',
    kind: 'tractor',
    outOfService: false,
    createdAt: T0,
    updatedAt: T0,
    ...overrides,
  };
}

export function makeSignature(overrides: Partial<Signature> = {}): Signature {
  return { name: 'Dana Driver', signedAt: T0, ...overrides };
}

export function makeDefect(overrides: Partial<InspectionDefect> = {}): InspectionDefect {
  return { itemId: 'brakes-service', unit: 'vehicle', ...overrides };
}

export function makeDraft(overrides: Partial<InspectionDraft> = {}): InspectionDraft {
  return {
    vehicleId: 'veh-a',
    tripType: 'pre-trip',
    date: '2026-08-24',
    defects: [],
    ...overrides,
  };
}

export function makeInspection(overrides: Partial<Inspection> = {}): Inspection {
  const defects = overrides.defects ?? [];
  return {
    id: testId('insp'),
    vehicleId: 'veh-a',
    tripType: 'pre-trip',
    date: '2026-08-24',
    condition: defects.length === 0 ? 'satisfactory' : 'defects',
    defects,
    driverSignature: makeSignature(),
    createdAt: T0,
    ...overrides,
  };
}

export function makeTicketDefect(overrides: Partial<TicketDefect> = {}): TicketDefect {
  return { itemId: 'brakes-service', unit: 'vehicle', ...overrides };
}

export function makeTicket(overrides: Partial<Ticket> = {}): Ticket {
  return {
    id: testId('tkt'),
    inspectionId: 'insp-a',
    vehicleId: 'veh-a',
    status: 'open',
    defects: [makeTicketDefect()],
    outOfService: false,
    openedAt: T0,
    ...overrides,
  };
}
