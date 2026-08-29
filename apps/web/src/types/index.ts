export type Role = 'driver' | 'mechanic' | 'manager';

export type TruckStatus =
  | 'ready'
  | 'needs_review'
  | 'in_repair'
  | 'out_of_service'
  | 'ready_for_release';

export interface Truck {
  id: string;
  unit: string;
  model: string;
  status: TruckStatus;
  assignedDriver?: string;
  issue?: string;
  maintenance: {
    lastOilChange: string;
    lastTireReplacement: string;
    lastMajorRepair: string;
  };
}

/** Status of a single walk-around inspection item. */
export type ItemStatus =
  | 'no_defect'
  | 'defective'
  | 'na'
  | 'satisfactory'
  | 'unsatisfactory'
  | 'out_of_service';

export type Priority = 'low' | 'medium' | 'high';

export interface InspectionItem {
  key: string;
  label: string;
  status: ItemStatus;
  notes: string;
  priority?: Priority;
  photo?: string | null;
}

export type InspectionStatus =
  | 'draft'
  | 'pending'
  | 'in_progress'
  | 'completed'
  | 'rejected';

export interface Inspection {
  id: string;
  truckId: string;
  driverName: string;
  odometer: string;
  submittedAt: string;
  status: InspectionStatus;
  items: InspectionItem[];
  hasDefects: boolean;
  workOrderId?: string;
}

export type WorkOrderStatus = 'pending' | 'in_progress' | 'completed';

export interface WorkOrder {
  id: string;
  inspectionId: string | null;
  truckId: string;
  issue: string;
  description: string;
  priority: Priority;
  status: WorkOrderStatus;
  assignedTo?: string;
  workPerformed: string;
  partsUsed: string;
  laborTime: string;
  photo?: string | null;
  createdAt: string;
  completedAt?: string;
}

export interface Message {
  id: string;
  role: Role;
  title: string;
  body: string;
  date: string;
  read: boolean;
  kind: 'repair_completed' | 'defect_reported' | 'rejected' | 'info';
  truckId?: string;
  workOrderId?: string;
}

export interface TruckEvent {
  id: string;
  truckId: string;
  date: string;
  label: string;
}

export interface TrainingVideo {
  id: string;
  title: string;
  duration: string;
  description: string;
  required: boolean;
}

export interface TrainingProgress {
  progress: number; // 0..100
  completed: boolean;
}

export interface Announcement {
  id: string;
  title: string;
  date: string;
  body: string;
}

export interface Session {
  role: Role;
  name: string;
}

export interface DemoState {
  session: Session | null;
  trucks: Truck[];
  inspections: Inspection[];
  workOrders: WorkOrder[];
  messages: Message[];
  events: TruckEvent[];
  training: Record<string, TrainingProgress>;
  acknowledged: string[];
}
