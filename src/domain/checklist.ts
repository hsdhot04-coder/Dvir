/**
 * The DVIR defect checklist, modeled on the item list of FMCSA §396.11 — the
 * same list printed on the paper forms drivers already know.
 *
 * The catalog is static code, not database rows: the list is fixed by
 * regulation, and stored inspections reference items by STABLE SLUG ID
 * ('brakes-service', never an array index), so reordering or rewording an item
 * here can never corrupt a report already on disk or in a backup file.
 */

export type UnitKind = 'power' | 'trailer';

export interface ChecklistItem {
  /** Stable slug. Persisted in inspections/tickets/backups — never change one. */
  id: string;
  category: string;
  label: string;
  /** Which kind of unit this item exists on. */
  appliesTo: UnitKind | 'both';
}

/** The one item whose defect note is the whole description. */
export const OTHER_ITEM_ID = 'other';

export const CHECKLIST_ITEMS: ChecklistItem[] = [
  // Brakes
  { id: 'brakes-service', category: 'Brakes', label: 'Service brakes', appliesTo: 'both' },
  { id: 'brakes-parking', category: 'Brakes', label: 'Parking brake', appliesTo: 'power' },
  { id: 'brakes-trailer', category: 'Brakes', label: 'Trailer brake connections', appliesTo: 'trailer' },
  { id: 'brakes-air-lines', category: 'Brakes', label: 'Air lines & hoses', appliesTo: 'both' },

  // Coupling
  { id: 'coupling-fifth-wheel', category: 'Coupling', label: 'Fifth wheel', appliesTo: 'power' },
  { id: 'coupling-devices', category: 'Coupling', label: 'Coupling devices & safety chains', appliesTo: 'both' },
  { id: 'coupling-kingpin', category: 'Coupling', label: 'Kingpin & apron', appliesTo: 'trailer' },

  // Engine & drivetrain
  { id: 'engine-operation', category: 'Engine', label: 'Engine operation', appliesTo: 'power' },
  { id: 'engine-oil-pressure', category: 'Engine', label: 'Oil pressure', appliesTo: 'power' },
  { id: 'engine-coolant', category: 'Engine', label: 'Coolant level & leaks', appliesTo: 'power' },
  { id: 'engine-belts', category: 'Engine', label: 'Belts & hoses', appliesTo: 'power' },
  { id: 'engine-transmission', category: 'Engine', label: 'Transmission & clutch', appliesTo: 'power' },
  { id: 'engine-exhaust', category: 'Engine', label: 'Exhaust system', appliesTo: 'power' },

  // Fuel
  { id: 'fuel-system', category: 'Fuel system', label: 'Fuel tanks, caps & leaks', appliesTo: 'power' },

  // Frame & body
  { id: 'frame-body', category: 'Frame & body', label: 'Frame, body & cargo securement', appliesTo: 'both' },
  { id: 'frame-doors', category: 'Frame & body', label: 'Doors & landing gear', appliesTo: 'trailer' },

  // Lights & electrical
  { id: 'lights-head', category: 'Lights', label: 'Headlights', appliesTo: 'power' },
  { id: 'lights-stop', category: 'Lights', label: 'Stop lamps', appliesTo: 'both' },
  { id: 'lights-tail', category: 'Lights', label: 'Tail lamps', appliesTo: 'both' },
  { id: 'lights-turn', category: 'Lights', label: 'Turn signals & flashers', appliesTo: 'both' },
  { id: 'lights-clearance', category: 'Lights', label: 'Clearance & marker lamps', appliesTo: 'both' },
  { id: 'lights-reflectors', category: 'Lights', label: 'Reflectors & conspicuity tape', appliesTo: 'both' },

  // Cab
  { id: 'cab-horn', category: 'Cab', label: 'Horn', appliesTo: 'power' },
  { id: 'cab-mirrors', category: 'Cab', label: 'Mirrors', appliesTo: 'power' },
  { id: 'cab-windshield', category: 'Cab', label: 'Windshield & wipers', appliesTo: 'power' },
  { id: 'cab-gauges', category: 'Cab', label: 'Gauges & warning lights', appliesTo: 'power' },
  { id: 'cab-seat-belts', category: 'Cab', label: 'Seat belts', appliesTo: 'power' },

  // Steering & suspension
  { id: 'steering-mechanism', category: 'Steering', label: 'Steering mechanism', appliesTo: 'power' },
  { id: 'suspension', category: 'Suspension', label: 'Springs, airbags & shocks', appliesTo: 'both' },

  // Wheels & tires
  { id: 'tires', category: 'Tires & wheels', label: 'Tires (tread, pressure, damage)', appliesTo: 'both' },
  { id: 'wheels-rims', category: 'Tires & wheels', label: 'Wheels, rims & lug nuts', appliesTo: 'both' },
  { id: 'mud-flaps', category: 'Tires & wheels', label: 'Mud flaps', appliesTo: 'both' },

  // Emergency equipment
  { id: 'emergency-extinguisher', category: 'Emergency equipment', label: 'Fire extinguisher', appliesTo: 'power' },
  { id: 'emergency-triangles', category: 'Emergency equipment', label: 'Reflective triangles / flares', appliesTo: 'power' },
  { id: 'emergency-spare-fuses', category: 'Emergency equipment', label: 'Spare fuses', appliesTo: 'power' },

  // Catch-all
  { id: OTHER_ITEM_ID, category: 'Other', label: 'Other (describe in note)', appliesTo: 'both' },
];

const BY_ID = new Map(CHECKLIST_ITEMS.map((item) => [item.id, item]));

export function itemById(id: string): ChecklistItem | undefined {
  return BY_ID.get(id);
}

/**
 * Display label for a stored item id. Falls back rather than throwing because a
 * backup written by a future build may reference items this build has never
 * heard of — that must degrade to "Unknown item", not crash a report screen.
 */
export function itemLabel(id: string): string {
  return BY_ID.get(id)?.label ?? 'Unknown item';
}

export function itemsFor(kind: UnitKind): ChecklistItem[] {
  return CHECKLIST_ITEMS.filter((item) => item.appliesTo === 'both' || item.appliesTo === kind);
}

/** The catalog's category order, preserved for grouped rendering. */
export function categoriesFor(kind: UnitKind): Array<{ category: string; items: ChecklistItem[] }> {
  const groups: Array<{ category: string; items: ChecklistItem[] }> = [];
  const index = new Map<string, number>();
  for (const item of itemsFor(kind)) {
    const at = index.get(item.category);
    if (at === undefined) {
      index.set(item.category, groups.length);
      groups.push({ category: item.category, items: [item] });
    } else {
      groups[at]!.items.push(item);
    }
  }
  return groups;
}
