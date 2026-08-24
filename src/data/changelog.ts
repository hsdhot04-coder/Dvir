export interface ChangelogEntry {
  version: string;
  date: string;
  title: string;
  changes: { kind: 'added' | 'changed' | 'fixed'; text: string }[];
}

/** Release history shown in-app and mirrored in CHANGELOG.md. */
export const CHANGELOG: ChangelogEntry[] = [
  {
    version: '0.2.0',
    date: '2026-08-24',
    title: 'Changelog & attribution',
    changes: [
      { kind: 'added', text: 'In-app changelog so the release history is visible during a demo.' },
      { kind: 'added', text: '"Powered by HYEB.DE" footer on every screen, driven by the branding config.' },
    ],
  },
  {
    version: '0.1.0',
    date: '2026-08-24',
    title: 'First interactive demo',
    changes: [
      { kind: 'added', text: 'Driver walk-around DVIR: 7 ordered steps, No Defect / Defective / N/A controls, notes, priority and photo attachment.' },
      { kind: 'added', text: 'Defect reporting that automatically opens a work order for the shop.' },
      { kind: 'added', text: 'Mechanic dashboard with pending, in-progress and completed counts, filters and DVIR review.' },
      { kind: 'added', text: 'Work orders: assign, record parts and labor, and complete with a repair photo.' },
      { kind: 'added', text: 'Driver notification and repair record when a work order is completed.' },
      { kind: 'added', text: 'Truck history timeline and maintenance dates for every unit.' },
      { kind: 'added', text: 'Truck status lifecycle with out-of-service units surfaced first.' },
      { kind: 'added', text: 'Training videos with progress tracking, and company updates with acknowledgement.' },
      { kind: 'added', text: 'Manager fleet overview preview.' },
      { kind: 'added', text: 'Reset Demo to replay the demonstration from the original data.' },
    ],
  },
];
