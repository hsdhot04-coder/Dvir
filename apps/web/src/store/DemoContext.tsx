import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import type {
  DemoState,
  Inspection,
  InspectionItem,
  Priority,
  Role,
  Truck,
  WorkOrder,
} from '../types';
import { createSeedState } from '../data/seed';
import { itemStatusLabel } from '../data/inspection';
import { uid } from '../utils/dates';

const STORAGE_KEY = 'dvir-fleet-demo-v1';

function loadState(): DemoState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return JSON.parse(raw) as DemoState;
  } catch {
    // corrupted storage — fall back to seed
  }
  return createSeedState();
}

/**
 * All demo "backend" behavior lives here, grouped by the future API module
 * that will own it (see src/services/api.ts). Each group can later be
 * swapped for a fetch client without changing any screen.
 */
export interface DemoActions {
  access: {
    login: (role: Role, name: string) => void;
    logout: () => void;
  };
  inspect: {
    submit: (input: {
      truckId: string;
      driverName: string;
      odometer: string;
      items: InspectionItem[];
      draft: boolean;
    }) => Inspection;
    reject: (inspectionId: string) => void;
  };
  repair: {
    assignToMe: (inspectionId: string, mechanicName: string) => WorkOrder | null;
    save: (
      workOrderId: string,
      fields: Partial<Pick<WorkOrder, 'workPerformed' | 'partsUsed' | 'laborTime' | 'photo'>>,
    ) => void;
    complete: (
      workOrderId: string,
      fields: Partial<Pick<WorkOrder, 'workPerformed' | 'partsUsed' | 'laborTime' | 'photo'>>,
    ) => void;
  };
  notify: {
    markRead: (messageId: string) => void;
  };
  training: {
    setProgress: (videoId: string, progress: number) => void;
  };
  policy: {
    acknowledge: (announcementId: string) => void;
  };
  resetDemo: () => void;
}

interface DemoContextValue extends DemoActions {
  state: DemoState;
  truckById: (id: string) => Truck | undefined;
}

const DemoContext = createContext<DemoContextValue | null>(null);

export function DemoProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<DemoState>(loadState);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // storage unavailable — demo still works in memory
    }
  }, [state]);

  const truckById = useCallback(
    (id: string) => state.trucks.find((t) => t.id === id),
    [state.trucks],
  );

  const value = useMemo<DemoContextValue>(() => {
    const update = (fn: (s: DemoState) => DemoState) => setState(fn);

    const addEvent = (s: DemoState, truckId: string, label: string): DemoState => ({
      ...s,
      events: [
        ...s.events,
        { id: uid('ev'), truckId, date: new Date().toISOString(), label },
      ],
    });

    const setTruckStatus = (
      s: DemoState,
      truckId: string,
      status: Truck['status'],
      issue?: string,
    ): DemoState => ({
      ...s,
      trucks: s.trucks.map((t) =>
        t.id === truckId ? { ...t, status, issue } : t,
      ),
    });

    return {
      state,
      truckById,

      access: {
        login: (role, name) =>
          update((s) => ({ ...s, session: { role, name } })),
        logout: () => update((s) => ({ ...s, session: null })),
      },

      inspect: {
        submit: ({ truckId, driverName, odometer, items, draft }) => {
          const defects = items.filter((i) => i.status === 'defective');
          const overall = items.find((i) => i.key === 'overall');
          const inspection: Inspection = {
            id: uid('insp'),
            truckId,
            driverName,
            odometer,
            submittedAt: new Date().toISOString(),
            status: draft ? 'draft' : 'pending',
            items,
            hasDefects: defects.length > 0,
          };

          update((s) => {
            let next = s;
            if (!draft && defects.length > 0) {
              const priorities: Priority[] = ['high', 'medium', 'low'];
              const priority =
                priorities.find((p) => defects.some((d) => (d.priority ?? 'medium') === p)) ??
                'medium';
              const wo: WorkOrder = {
                id: uid('wo'),
                inspectionId: inspection.id,
                truckId,
                issue: defects.map((d) => `${d.label} — Defective`).join(', '),
                description: defects
                  .map((d) => d.notes || `${d.label} reported defective.`)
                  .join(' '),
                priority,
                status: 'pending',
                workPerformed: '',
                partsUsed: '',
                laborTime: '',
                createdAt: new Date().toISOString(),
              };
              inspection.workOrderId = wo.id;
              next = { ...next, workOrders: [wo, ...next.workOrders] };
            }
            next = {
              ...next,
              inspections: [inspection, ...next.inspections],
            };
            if (!draft) {
              const oos = overall?.status === 'out_of_service';
              if (oos) {
                next = setTruckStatus(next, truckId, 'out_of_service', inspection.workOrderId ? undefined : 'Marked out of service by driver');
              } else if (defects.length > 0) {
                next = setTruckStatus(next, truckId, 'needs_review');
              }
              next = addEvent(
                next,
                truckId,
                defects.length > 0
                  ? `DVIR submitted — ${defects
                      .map((d) => d.label.toLowerCase())
                      .join(', ')} defect reported`
                  : 'DVIR submitted — no defects',
              );
              if (defects.length > 0) {
                next = addEvent(next, truckId, 'Work order created for mechanic review');
              }
            }
            return next;
          });
          return inspection;
        },

        reject: (inspectionId) =>
          update((s) => {
            const insp = s.inspections.find((i) => i.id === inspectionId);
            if (!insp) return s;
            let next: DemoState = {
              ...s,
              inspections: s.inspections.map((i) =>
                i.id === inspectionId ? { ...i, status: 'rejected' as const } : i,
              ),
              messages: [
                {
                  id: uid('msg'),
                  role: 'driver' as const,
                  title: 'Inspection Rejected',
                  body: `Your DVIR for ${s.trucks.find((t) => t.id === insp.truckId)?.unit ?? 'your unit'} was rejected by the shop. Please re-inspect and resubmit.`,
                  date: new Date().toISOString(),
                  read: false,
                  kind: 'rejected' as const,
                  truckId: insp.truckId,
                },
                ...s.messages,
              ],
            };
            next = addEvent(next, insp.truckId, 'DVIR rejected by mechanic');
            return next;
          }),
      },

      repair: {
        assignToMe: (inspectionId, mechanicName) => {
          const insp = state.inspections.find((i) => i.id === inspectionId);
          if (!insp) return null;
          let wo = insp.workOrderId
            ? state.workOrders.find((w) => w.id === insp.workOrderId) ?? null
            : null;

          update((s) => {
            let next: DemoState = {
              ...s,
              inspections: s.inspections.map((i) =>
                i.id === inspectionId ? { ...i, status: 'in_progress' as const } : i,
              ),
              workOrders: s.workOrders.map((w) =>
                w.id === insp.workOrderId
                  ? { ...w, status: 'in_progress' as const, assignedTo: mechanicName }
                  : w,
              ),
            };
            next = setTruckStatus(next, insp.truckId, 'in_repair');
            next = addEvent(next, insp.truckId, `Assigned to ${mechanicName} — in repair`);
            return next;
          });
          if (wo) wo = { ...wo, status: 'in_progress', assignedTo: mechanicName };
          return wo;
        },

        save: (workOrderId, fields) =>
          update((s) => ({
            ...s,
            workOrders: s.workOrders.map((w) =>
              w.id === workOrderId ? { ...w, ...fields } : w,
            ),
          })),

        complete: (workOrderId, fields) =>
          update((s) => {
            const wo = s.workOrders.find((w) => w.id === workOrderId);
            if (!wo) return s;
            const truck = s.trucks.find((t) => t.id === wo.truckId);
            let next: DemoState = {
              ...s,
              workOrders: s.workOrders.map((w) =>
                w.id === workOrderId
                  ? {
                      ...w,
                      ...fields,
                      status: 'completed' as const,
                      completedAt: new Date().toISOString(),
                    }
                  : w,
              ),
              inspections: s.inspections.map((i) =>
                i.workOrderId === workOrderId
                  ? { ...i, status: 'completed' as const }
                  : i,
              ),
              messages: [
                {
                  id: uid('msg'),
                  role: 'driver' as const,
                  title: 'Vehicle Repair Completed',
                  body: `Your reported issue for ${truck?.unit ?? 'your unit'} has been repaired.`,
                  date: new Date().toISOString(),
                  read: false,
                  kind: 'repair_completed' as const,
                  truckId: wo.truckId,
                  workOrderId,
                },
                ...s.messages,
              ],
            };
            next = setTruckStatus(next, wo.truckId, 'ready_for_release', undefined);
            next = addEvent(next, wo.truckId, 'Repair completed — work order closed');
            next = addEvent(next, wo.truckId, 'Driver notified');
            return next;
          }),
      },

      notify: {
        markRead: (messageId) =>
          update((s) => ({
            ...s,
            messages: s.messages.map((m) =>
              m.id === messageId ? { ...m, read: true } : m,
            ),
          })),
      },

      training: {
        setProgress: (videoId, progress) =>
          update((s) => ({
            ...s,
            training: {
              ...s.training,
              [videoId]: {
                progress: Math.max(progress, s.training[videoId]?.progress ?? 0),
                completed: progress >= 100 || (s.training[videoId]?.completed ?? false),
              },
            },
          })),
      },

      policy: {
        acknowledge: (announcementId) =>
          update((s) =>
            s.acknowledged.includes(announcementId)
              ? s
              : { ...s, acknowledged: [...s.acknowledged, announcementId] },
          ),
      },

      resetDemo: () => {
        try {
          localStorage.removeItem(STORAGE_KEY);
        } catch {
          // ignore
        }
        setState(createSeedState());
      },
    };
  }, [state, truckById]);

  return <DemoContext.Provider value={value}>{children}</DemoContext.Provider>;
}

export function useDemo(): DemoContextValue {
  const ctx = useContext(DemoContext);
  if (!ctx) throw new Error('useDemo must be used inside DemoProvider');
  return ctx;
}

export { itemStatusLabel };
