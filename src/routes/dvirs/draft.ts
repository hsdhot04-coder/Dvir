import type { DefectUnit } from '@/domain/types';

/** A checklist item the driver has flagged, keyed by unit + item. */
export interface MarkedDefect {
  itemId: string;
  unit: DefectUnit;
  note: string;
}

export function defectKey(unit: DefectUnit, itemId: string): string {
  return `${unit}:${itemId}`;
}
