import { Badge } from '@/components/ui/misc';
import type { VehicleStatus } from '@/domain/fleet';
import type { InspectionCondition, TicketStatus } from '@/domain/types';

/**
 * One vocabulary of status pills for the whole app, so "out of service" is the
 * same red everywhere a unit can appear.
 */

export function VehicleStatusPill({ status }: { status: VehicleStatus }) {
  switch (status) {
    case 'ok':
      return <Badge tone="good">In service</Badge>;
    case 'defects-open':
      return <Badge tone="warn">Defects open</Badge>;
    case 'out-of-service':
      return <Badge tone="danger">Out of service</Badge>;
  }
}

export function ConditionPill({ condition }: { condition: InspectionCondition }) {
  return condition === 'satisfactory' ? (
    <Badge tone="good">Satisfactory</Badge>
  ) : (
    <Badge tone="warn">Defects</Badge>
  );
}

export function TicketStatusPill({ status }: { status: TicketStatus }) {
  switch (status) {
    case 'open':
      return <Badge tone="warn">Open</Badge>;
    case 'completed':
      return <Badge tone="brand">Awaiting driver review</Badge>;
    case 'closed':
      return <Badge tone="good">Closed</Badge>;
  }
}
