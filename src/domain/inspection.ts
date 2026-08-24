import { isHHmm, isIsoDate, type Millis } from './dates';
import { itemById, OTHER_ITEM_ID } from './checklist';
import type {
  Inspection,
  InspectionCondition,
  InspectionDefect,
  Signature,
  Ticket,
  TripType,
  Uuid,
} from './types';

/** What the New DVIR screen accumulates before submit. */
export interface InspectionDraft {
  vehicleId: Uuid | '';
  trailerId?: Uuid;
  tripType: TripType;
  date: string;
  time?: string;
  odometer?: number;
  location?: string;
  defects: InspectionDefect[];
  remarks?: string;
}

export interface DraftError {
  /** Which form field the message belongs against. */
  field: 'vehicleId' | 'trailerId' | 'date' | 'time' | 'odometer' | 'defects' | 'signature';
  message: string;
}

/**
 * Validate a draft plus the signature about to seal it.
 *
 * Returns every problem at once rather than the first: the form shows them all
 * inline, and a driver on a phone should not fix one field per submit attempt.
 */
export function validateDraft(draft: InspectionDraft, signatureName: string): DraftError[] {
  const errors: DraftError[] = [];

  if (!draft.vehicleId) {
    errors.push({ field: 'vehicleId', message: 'Pick the vehicle you inspected.' });
  }
  if (!isIsoDate(draft.date)) {
    errors.push({ field: 'date', message: 'Enter a valid date.' });
  }
  if (draft.time !== undefined && draft.time !== '' && !isHHmm(draft.time)) {
    errors.push({ field: 'time', message: 'Enter the time as HH:MM.' });
  }
  if (draft.odometer !== undefined && (!Number.isFinite(draft.odometer) || draft.odometer < 0)) {
    errors.push({ field: 'odometer', message: 'The odometer reading must be a positive number.' });
  }
  if (draft.defects.some((d) => d.unit === 'trailer') && !draft.trailerId) {
    errors.push({
      field: 'trailerId',
      message: 'A trailer defect was marked, but no trailer is attached to this report.',
    });
  }
  for (const defect of draft.defects) {
    if (defect.itemId === OTHER_ITEM_ID && !defect.note?.trim()) {
      errors.push({ field: 'defects', message: '"Other" defects need a note describing the problem.' });
      break;
    }
  }
  if (!signatureName.trim()) {
    errors.push({ field: 'signature', message: 'Type your name to sign the report.' });
  }

  return errors;
}

export function deriveCondition(defects: InspectionDefect[]): InspectionCondition {
  return defects.length === 0 ? 'satisfactory' : 'defects';
}

/**
 * Seal a draft into an immutable Inspection.
 *
 * Assumes the draft already passed validateDraft — call sites go through the
 * repository, which enforces that. Notes are trimmed here so the stored report
 * never carries accidental whitespace into the mechanic's ticket copy.
 */
export function finalizeInspection(
  draft: InspectionDraft,
  signature: Signature,
  id: Uuid,
  at: Millis,
): Inspection {
  return {
    id,
    vehicleId: draft.vehicleId as Uuid,
    trailerId: draft.trailerId || undefined,
    tripType: draft.tripType,
    date: draft.date,
    time: draft.time || undefined,
    odometer: draft.odometer,
    location: draft.location?.trim() || undefined,
    condition: deriveCondition(draft.defects),
    defects: draft.defects.map((d) => ({
      itemId: d.itemId,
      unit: d.unit,
      note: d.note?.trim() || undefined,
    })),
    remarks: draft.remarks?.trim() || undefined,
    driverSignature: { name: signature.name.trim(), signedAt: signature.signedAt },
    createdAt: at,
  };
}

/**
 * The ticket a submitted inspection opens for the shop — or null for a clean
 * report, which is the common case and must stay ticket-free.
 *
 * Defects are COPIED, not referenced: the inspection is the driver's immutable
 * statement, the ticket is the mechanic's working document.
 */
export function buildTicket(inspection: Inspection, id: Uuid, at: Millis): Ticket | null {
  if (inspection.defects.length === 0) return null;
  return {
    id,
    inspectionId: inspection.id,
    vehicleId: inspection.vehicleId,
    trailerId: inspection.trailerId,
    status: 'open',
    defects: inspection.defects.map((d) => ({ ...d })),
    outOfService: false,
    openedAt: at,
  };
}

/** Human summary of what a report's defects touch, for list rows. */
export function defectSummary(defects: InspectionDefect[]): string {
  if (defects.length === 0) return 'No defects';
  const labels = defects.map((d) => itemById(d.itemId)?.label ?? 'Unknown item');
  if (labels.length <= 2) return labels.join(', ');
  return `${labels.slice(0, 2).join(', ')} +${labels.length - 2} more`;
}
