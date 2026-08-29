import type {
  Announcement,
  DemoState,
  Inspection,
  InspectionItem,
  TrainingVideo,
} from '../types';
import { daysAgo } from '../utils/dates';

function cleanItems(): InspectionItem[] {
  return [
    { key: 'lights', label: 'Lights / Reflectors', status: 'no_defect', notes: '' },
    { key: 'brakes', label: 'Brakes', status: 'no_defect', notes: '' },
    { key: 'tires', label: 'Tires / Wheels', status: 'no_defect', notes: '' },
    { key: 'coupling', label: 'Coupling Devices', status: 'no_defect', notes: '' },
    { key: 'safety', label: 'Safety Equipment', status: 'no_defect', notes: '' },
    { key: 'overall', label: 'Overall Vehicle Condition', status: 'satisfactory', notes: '' },
  ];
}

const seedInspections: Inspection[] = [
  {
    id: 'insp_seed_1',
    truckId: 't123',
    driverName: 'John Driver',
    odometer: '125,180',
    submittedAt: daysAgo(1, 14, 15),
    status: 'completed',
    items: cleanItems(),
    hasDefects: false,
  },
  {
    id: 'insp_seed_2',
    truckId: 't123',
    driverName: 'John Driver',
    odometer: '124,890',
    submittedAt: daysAgo(2, 8, 30),
    status: 'completed',
    items: cleanItems(),
    hasDefects: false,
  },
  {
    id: 'insp_seed_3',
    truckId: 't789',
    driverName: 'Carlos Vega',
    odometer: '88,240',
    submittedAt: daysAgo(1, 16, 20),
    status: 'completed',
    items: cleanItems(),
    hasDefects: false,
  },
  {
    id: 'insp_seed_4',
    truckId: 't456',
    driverName: 'Dana Miles',
    odometer: '210,455',
    submittedAt: daysAgo(0, 7, 45),
    status: 'in_progress',
    items: cleanItems().map((i) =>
      i.key === 'brakes'
        ? { ...i, status: 'defective' as const, notes: 'Air pressure drops while parked.', priority: 'high' as const }
        : i,
    ),
    hasDefects: true,
    workOrderId: 'wo_seed_1',
  },
];

export const TRAINING_VIDEOS: TrainingVideo[] = [
  {
    id: 'tv1',
    title: 'DVIR Overview',
    duration: '5:32',
    description:
      'Why daily vehicle inspection reports matter, what the law requires, and how to complete one in this app.',
    required: true,
  },
  {
    id: 'tv2',
    title: 'Brake System Inspection',
    duration: '8:15',
    description:
      'How to check service brakes, the parking brake, air lines and listen for leaks during your walk-around.',
    required: true,
  },
  {
    id: 'tv3',
    title: 'Tire Inspection Guide',
    duration: '6:45',
    description:
      'Measuring tread depth, spotting uneven wear, checking inflation and inspecting rims and lug nuts.',
    required: true,
  },
  {
    id: 'tv4',
    title: 'Lights & Electrical',
    duration: '7:20',
    description:
      'Verifying headlights, signals, brake lights, reflectors and trailer connections.',
    required: false,
  },
  {
    id: 'tv5',
    title: 'Coupling Devices',
    duration: '4:30',
    description:
      'Fifth wheel, kingpin, safety chains and how to spot coupling wear before it becomes a defect.',
    required: false,
  },
];

export const ANNOUNCEMENTS: Announcement[] = [
  {
    id: 'a1',
    title: 'New DVIR Policy Update',
    date: daysAgo(2, 9, 0),
    body: 'Starting next month, all drivers must complete a DVIR before every shift, including short local runs. Inspections are reviewed by the shop within 24 hours. Please review the updated policy in the driver handbook.',
  },
  {
    id: 'a2',
    title: 'Winter Inspection Procedure',
    date: daysAgo(5, 9, 0),
    body: 'Cold-weather season adds three checks to your walk-around: air tank moisture drain, washer fluid level, and tire chain condition. The training video will be updated shortly.',
  },
  {
    id: 'a3',
    title: 'Updated Tire Inspection Requirements',
    date: daysAgo(8, 9, 0),
    body: 'Minimum steer-tire tread depth has been raised to 5/32". Any tire at or below the limit must be reported as Defective with a photo so the shop can schedule replacement.',
  },
  {
    id: 'a4',
    title: 'New Safety Training Available',
    date: daysAgo(10, 9, 0),
    body: 'A new "Coupling Devices" training video is now available in the Training tab. It is optional for now and will become required next quarter.',
  },
];

export function createSeedState(): DemoState {
  return {
    session: null,
    trucks: [
      {
        id: 't123',
        unit: 'Unit #123',
        model: 'Peterbilt 579',
        status: 'ready',
        assignedDriver: 'John Driver',
        maintenance: {
          lastOilChange: daysAgo(24),
          lastTireReplacement: daysAgo(160),
          lastMajorRepair: daysAgo(75),
        },
      },
      {
        id: 't456',
        unit: 'Unit #456',
        model: 'Kenworth T680',
        status: 'in_repair',
        assignedDriver: 'Dana Miles',
        issue: 'Brakes — air leak',
        maintenance: {
          lastOilChange: daysAgo(12),
          lastTireReplacement: daysAgo(90),
          lastMajorRepair: daysAgo(200),
        },
      },
      {
        id: 't789',
        unit: 'Unit #789',
        model: 'Freightliner Cascadia',
        status: 'ready',
        assignedDriver: 'Carlos Vega',
        maintenance: {
          lastOilChange: daysAgo(30),
          lastTireReplacement: daysAgo(45),
          lastMajorRepair: daysAgo(120),
        },
      },
      {
        id: 't234',
        unit: 'Unit #234',
        model: 'Volvo VNL 860',
        status: 'out_of_service',
        issue: 'Brake defect',
        maintenance: {
          lastOilChange: daysAgo(40),
          lastTireReplacement: daysAgo(110),
          lastMajorRepair: daysAgo(15),
        },
      },
      {
        id: 't567',
        unit: 'Unit #567',
        model: 'Mack Anthem',
        status: 'out_of_service',
        issue: 'Steer tire blowout',
        maintenance: {
          lastOilChange: daysAgo(18),
          lastTireReplacement: daysAgo(3),
          lastMajorRepair: daysAgo(3),
        },
      },
    ],
    inspections: seedInspections,
    workOrders: [
      {
        id: 'wo_seed_1',
        inspectionId: 'insp_seed_4',
        truckId: 't456',
        issue: 'Brakes — Defective',
        description: 'Air pressure drops while parked.',
        priority: 'high',
        status: 'in_progress',
        assignedTo: 'Mike Mechanic',
        workPerformed: '',
        partsUsed: '',
        laborTime: '',
        createdAt: daysAgo(0, 8, 0),
      },
      {
        id: 'wo_seed_2',
        inspectionId: null,
        truckId: 't789',
        issue: 'Scheduled maintenance',
        description: 'A-service: oil change, filters, chassis lube.',
        priority: 'low',
        status: 'completed',
        assignedTo: 'Mike Mechanic',
        workPerformed: 'Completed A-service per schedule.',
        partsUsed: 'Oil filter, fuel filter, 40qt 15W-40',
        laborTime: '2.0',
        createdAt: daysAgo(6, 9, 0),
        completedAt: daysAgo(6, 13, 30),
      },
      {
        id: 'wo_seed_3',
        inspectionId: null,
        truckId: 't567',
        issue: 'Tires — Defective',
        description: 'Steer tire blowout on I-80. Towed in.',
        priority: 'high',
        status: 'pending',
        workPerformed: '',
        partsUsed: '',
        laborTime: '',
        createdAt: daysAgo(1, 11, 0),
      },
    ],
    messages: [
      {
        id: 'msg_seed_1',
        role: 'driver',
        title: 'New Safety Training Available',
        body: 'A new "Coupling Devices" training video has been added to your Training tab. It is optional for now and will become required next quarter.',
        date: daysAgo(3, 10, 0),
        read: false,
        kind: 'info',
      },
      {
        id: 'msg_seed_2',
        role: 'driver',
        title: 'Welcome to DVIR Fleet',
        body: 'This is a sample demo environment. Complete a walk-around inspection from the Home tab to see the full driver-to-mechanic workflow.',
        date: daysAgo(7, 9, 0),
        read: true,
        kind: 'info',
      },
    ],
    events: [
      { id: 'ev1', truckId: 't123', date: daysAgo(24, 10, 0), label: 'Oil change completed' },
      { id: 'ev2', truckId: 't123', date: daysAgo(2, 8, 30), label: 'DVIR submitted — no defects' },
      { id: 'ev3', truckId: 't123', date: daysAgo(1, 14, 15), label: 'DVIR submitted — no defects' },
      { id: 'ev4', truckId: 't456', date: daysAgo(0, 7, 45), label: 'DVIR submitted — brake defect reported' },
      { id: 'ev5', truckId: 't456', date: daysAgo(0, 8, 0), label: 'Work order created' },
      { id: 'ev6', truckId: 't456', date: daysAgo(0, 8, 10), label: 'Assigned to Mike Mechanic — in repair' },
    ],
    training: {
      tv1: { progress: 100, completed: true },
      tv2: { progress: 100, completed: true },
    },
    acknowledged: [],
  };
}

/** Displayed fleet size for the manager preview (demo lists 5 of 25 trucks). */
export const FLEET_SIZE = 25;
