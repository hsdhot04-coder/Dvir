import type { ItemStatus } from '../types';

/**
 * Walk-around inspection sequence — ordered the way a driver naturally
 * walks around the truck, so one loop covers everything.
 */
export interface InspectionStepDef {
  key: string;
  title: string;
  hint: string;
  type: 'odometer' | 'choice' | 'overall';
}

export const INSPECTION_STEPS: InspectionStepDef[] = [
  {
    key: 'odometer',
    title: 'Odometer',
    hint: 'Enter current odometer reading',
    type: 'odometer',
  },
  {
    key: 'lights',
    title: 'Lights / Reflectors',
    hint: 'Headlights, turn signals, brake lights, reflectors',
    type: 'choice',
  },
  {
    key: 'brakes',
    title: 'Brakes',
    hint: 'Service brakes, parking brake, air lines',
    type: 'choice',
  },
  {
    key: 'tires',
    title: 'Tires / Wheels',
    hint: 'Tread depth, inflation, rims, lug nuts',
    type: 'choice',
  },
  {
    key: 'coupling',
    title: 'Coupling Devices',
    hint: 'Fifth wheel, kingpin, safety chains',
    type: 'choice',
  },
  {
    key: 'safety',
    title: 'Safety Equipment',
    hint: 'Fire extinguisher, triangles, spare fuses',
    type: 'choice',
  },
  {
    key: 'overall',
    title: 'Overall Vehicle Condition',
    hint: 'Select overall condition',
    type: 'overall',
  },
];

export const CHOICE_OPTIONS: { value: ItemStatus; label: string }[] = [
  { value: 'no_defect', label: 'No Defects' },
  { value: 'defective', label: 'Defective' },
  { value: 'na', label: 'N/A' },
];

export const OVERALL_OPTIONS: { value: ItemStatus; label: string }[] = [
  { value: 'satisfactory', label: 'Satisfactory' },
  { value: 'unsatisfactory', label: 'Unsatisfactory' },
  { value: 'out_of_service', label: 'Out of Service' },
];

export function itemStatusLabel(status: ItemStatus): string {
  switch (status) {
    case 'no_defect':
      return 'No Defects';
    case 'defective':
      return 'Defective';
    case 'na':
      return 'N/A';
    case 'satisfactory':
      return 'Satisfactory';
    case 'unsatisfactory':
      return 'Unsatisfactory';
    case 'out_of_service':
      return 'Out of Service';
  }
}
