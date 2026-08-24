import type { IsoDate, Millis } from './dates';

export type Uuid = string;

// ---------------------------------------------------------------- vehicles ---

export type VehicleKind = 'tractor' | 'straight-truck' | 'trailer';

export interface Vehicle {
  id: Uuid;
  /** Fleet unit number — how drivers actually refer to a truck ("101", "TRL-51"). */
  unitNumber: string;
  kind: VehicleKind;
  plate?: string;
  make?: string;
  model?: string;
  year?: number;
  /** Last reported odometer, updated when a DVIR that carries one is submitted. */
  odometer?: number;
  /**
   * Set while a mechanic has the unit tagged out. Mirrors the flag on the open
   * ticket; certifying the ticket clears it.
   */
  outOfService: boolean;
  archived?: boolean;
  createdAt: Millis;
  updatedAt: Millis;
}

export function isPowerUnit(kind: VehicleKind): boolean {
  return kind !== 'trailer';
}

// -------------------------------------------------------------- signatures ---

/**
 * A typed-name signature. `signedAt` is the wall-clock moment of signing; the
 * name comes prefilled from Settings but is editable at the point of signing so
 * a relief driver or a second mechanic can sign as themselves.
 */
export interface Signature {
  name: string;
  signedAt: Millis;
}

// ------------------------------------------------------------- inspections ---

export type TripType = 'pre-trip' | 'post-trip';

/** Which unit of a tractor+trailer combination a defect was found on. */
export type DefectUnit = 'vehicle' | 'trailer';

export interface InspectionDefect {
  /** Stable slug id into the checklist catalog (domain/checklist.ts). */
  itemId: string;
  unit: DefectUnit;
  note?: string;
}

export type InspectionCondition = 'satisfactory' | 'defects';

/**
 * One DVIR. Immutable once submitted, like the paper form it replaces — a
 * mistake is corrected by filing a new report, not by editing history.
 */
export interface Inspection {
  id: Uuid;
  vehicleId: Uuid;
  trailerId?: Uuid;
  tripType: TripType;
  date: IsoDate;
  /** 'HH:mm' wall-clock time, optional. */
  time?: string;
  odometer?: number;
  location?: string;
  /** Derived from `defects` at submit; denormalized so lists never re-derive it. */
  condition: InspectionCondition;
  defects: InspectionDefect[];
  remarks?: string;
  driverSignature: Signature;
  /** Set when this report's defects opened a repair ticket. */
  ticketId?: Uuid;
  createdAt: Millis;
}

// ----------------------------------------------------------------- tickets ---

export type DefectResolution = 'repaired' | 'no-repair-needed';

export interface TicketDefect extends InspectionDefect {
  resolution?: DefectResolution;
  mechanicNote?: string;
}

/**
 * open      — defects reported, waiting on the shop.
 * completed — mechanic resolved every defect and certified; waiting on the
 *             driver's review signature.
 * closed    — driver reviewed the repairs and signed off. Done.
 */
export type TicketStatus = 'open' | 'completed' | 'closed';

export interface Ticket {
  id: Uuid;
  inspectionId: Uuid;
  vehicleId: Uuid;
  trailerId?: Uuid;
  status: TicketStatus;
  /** Copied from the inspection at creation; the mechanic annotates in place. */
  defects: TicketDefect[];
  /**
   * The mechanic's severity call, not the driver's. Toggling it while the
   * ticket is open tags the vehicle out of service; certifying clears it.
   * This flag IS the queue priority — there is deliberately no separate one.
   */
  outOfService: boolean;
  mechanicSignature?: Signature;
  reviewSignature?: Signature;
  openedAt: Millis;
  completedAt?: Millis;
  closedAt?: Millis;
}

// ---------------------------------------------------------------- settings ---

export interface Settings {
  id: 'singleton';
  schemaVersion: number;
  /** Prefills the driver signature panel. */
  driverName: string;
  /** Prefills the mechanic signature panel. */
  mechanicName: string;
  carrierName?: string;
  theme: 'system' | 'light' | 'dark';
  /** When the last JSON backup was taken; drives the backup nudge. */
  lastExportAt?: Millis;
  exportReminderDays: number;
  updatedAt: Millis;
}
