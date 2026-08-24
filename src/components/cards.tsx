import { ChevronRight, PlayCircle, CheckCircle2, Truck as TruckIcon, Wrench } from 'lucide-react';
import type { Inspection, TrainingProgress, TrainingVideo, Truck, WorkOrder } from '../types';
import { fmtDateTime } from '../utils/dates';
import {
  Card,
  InspectionBadge,
  PriorityBadge,
  ProgressBar,
  TruckBadge,
  WorkOrderBadge,
} from './ui';

export function InspectionCard({
  inspection,
  truck,
  onClick,
  showDriver = false,
}: {
  inspection: Inspection;
  truck?: Truck;
  onClick?: () => void;
  showDriver?: boolean;
}) {
  return (
    <Card onClick={onClick} className="flex items-center gap-3">
      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[var(--brand-light)] text-[var(--brand-dark)]">
        <TruckIcon size={22} />
      </div>
      <div className="min-w-0 flex-1">
        <div className="font-semibold text-slate-900">
          {truck?.unit ?? 'Unknown unit'}{' '}
          <span className="font-normal text-slate-500">{truck?.model}</span>
        </div>
        <div className="text-sm text-slate-500">
          {fmtDateTime(inspection.submittedAt)}
          {showDriver && ` · ${inspection.driverName}`}
          {inspection.hasDefects && (
            <span className="ml-1 font-semibold text-red-600">· Defect</span>
          )}
        </div>
      </div>
      <InspectionBadge status={inspection.status} />
      {onClick && <ChevronRight size={18} className="shrink-0 text-slate-300" />}
    </Card>
  );
}

export function WorkOrderCard({
  workOrder,
  truck,
  onClick,
}: {
  workOrder: WorkOrder;
  truck?: Truck;
  onClick?: () => void;
}) {
  return (
    <Card onClick={onClick} className="flex items-center gap-3">
      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[var(--brand-light)] text-[var(--brand-dark)]">
        <Wrench size={20} />
      </div>
      <div className="min-w-0 flex-1">
        <div className="truncate font-semibold text-slate-900">{workOrder.issue}</div>
        <div className="flex items-center gap-2 text-sm text-slate-500">
          <span>
            {truck?.unit} · {truck?.model}
          </span>
          <PriorityBadge priority={workOrder.priority} />
        </div>
      </div>
      <WorkOrderBadge status={workOrder.status} />
      {onClick && <ChevronRight size={18} className="shrink-0 text-slate-300" />}
    </Card>
  );
}

export function TruckCard({ truck, onClick }: { truck: Truck; onClick?: () => void }) {
  const oos = truck.status === 'out_of_service';
  return (
    <Card
      onClick={onClick}
      className={`flex items-center gap-3 ${oos ? 'border-red-300 bg-red-50' : ''}`}
    >
      <div
        className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${
          oos ? 'bg-red-600 text-white' : 'bg-[var(--brand-light)] text-[var(--brand-dark)]'
        }`}
      >
        <TruckIcon size={22} />
      </div>
      <div className="min-w-0 flex-1">
        <div className="font-semibold text-slate-900">
          {truck.unit} <span className="font-normal text-slate-500">{truck.model}</span>
        </div>
        <div className="text-sm text-slate-500">
          {truck.issue ? (
            <span className={oos ? 'font-medium text-red-700' : ''}>Issue: {truck.issue}</span>
          ) : (
            truck.assignedDriver ?? 'Unassigned'
          )}
        </div>
      </div>
      <TruckBadge status={truck.status} />
      {onClick && <ChevronRight size={18} className="shrink-0 text-slate-300" />}
    </Card>
  );
}

export function VideoCard({
  video,
  progress,
  onClick,
}: {
  video: TrainingVideo;
  progress?: TrainingProgress;
  onClick: () => void;
}) {
  const done = progress?.completed ?? false;
  return (
    <Card onClick={onClick} className="flex items-center gap-3">
      <div className="flex h-12 w-16 shrink-0 items-center justify-center rounded-xl bg-slate-900 text-white">
        {done ? (
          <CheckCircle2 size={22} className="text-green-400" />
        ) : (
          <PlayCircle size={24} />
        )}
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="truncate font-semibold text-slate-900">{video.title}</span>
          {video.required && (
            <span className="rounded-full bg-[var(--brand-light)] px-2 py-0.5 text-[10px] font-bold uppercase text-[var(--brand-dark)]">
              Required
            </span>
          )}
        </div>
        <div className="text-sm text-slate-500">{video.duration}</div>
        {progress && progress.progress > 0 && !done && (
          <ProgressBar value={progress.progress} className="mt-1.5" />
        )}
      </div>
      {done && <span className="text-xs font-bold text-green-600">COMPLETED ✓</span>}
      <ChevronRight size={18} className="shrink-0 text-slate-300" />
    </Card>
  );
}
