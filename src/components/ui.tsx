import type { ButtonHTMLAttributes, ReactNode } from 'react';
import type { InspectionStatus, TruckStatus, WorkOrderStatus, Priority } from '../types';
import { branding } from '../config/branding';

/* ---------- Button ---------- */

type Variant = 'primary' | 'secondary' | 'danger' | 'ghost' | 'outline';

const variantClasses: Record<Variant, string> = {
  primary:
    'bg-[var(--brand)] text-white hover:bg-[var(--brand-dark)] active:bg-[var(--brand-dark)] shadow-sm',
  secondary:
    'bg-slate-100 text-slate-700 hover:bg-slate-200 border border-slate-200',
  danger: 'bg-red-600 text-white hover:bg-red-700 shadow-sm',
  ghost: 'text-[var(--brand)] hover:bg-[var(--brand-faint)]',
  outline:
    'border-2 border-[var(--brand)] text-[var(--brand)] hover:bg-[var(--brand-faint)]',
};

export function Button({
  variant = 'primary',
  size = 'lg',
  className = '',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: Variant;
  size?: 'lg' | 'md' | 'sm';
}) {
  const sizes = {
    lg: 'min-h-[52px] px-5 text-base',
    md: 'min-h-[44px] px-4 text-sm',
    sm: 'min-h-[36px] px-3 text-sm',
  };
  return (
    <button
      className={`inline-flex items-center justify-center gap-2 rounded-xl font-semibold transition-colors disabled:opacity-50 disabled:pointer-events-none ${sizes[size]} ${variantClasses[variant]} ${className}`}
      {...props}
    />
  );
}

/* ---------- Card ---------- */

export function Card({
  children,
  className = '',
  onClick,
}: {
  children: ReactNode;
  className?: string;
  onClick?: () => void;
}) {
  const interactive = onClick
    ? 'cursor-pointer hover:border-slate-300 hover:shadow transition-all active:scale-[0.99]'
    : '';
  return (
    <div
      onClick={onClick}
      className={`rounded-2xl border border-slate-200 bg-white p-4 shadow-sm ${interactive} ${className}`}
    >
      {children}
    </div>
  );
}

/* ---------- Status badges ---------- */

function Badge({ className, children }: { className: string; children: ReactNode }) {
  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold whitespace-nowrap ${className}`}
    >
      {children}
    </span>
  );
}

export function InspectionBadge({ status }: { status: InspectionStatus }) {
  const map: Record<InspectionStatus, [string, string]> = {
    draft: ['Draft', 'bg-slate-100 text-slate-600'],
    pending: ['Pending Review', 'bg-amber-100 text-amber-800'],
    in_progress: ['In Progress', 'bg-blue-100 text-blue-800'],
    completed: ['Completed', 'bg-green-100 text-green-800'],
    rejected: ['Rejected', 'bg-red-100 text-red-800'],
  };
  const [label, cls] = map[status];
  return <Badge className={cls}>{label}</Badge>;
}

export function WorkOrderBadge({ status }: { status: WorkOrderStatus }) {
  const map: Record<WorkOrderStatus, [string, string]> = {
    pending: ['Pending', 'bg-amber-100 text-amber-800'],
    in_progress: ['In Progress', 'bg-blue-100 text-blue-800'],
    completed: ['Completed', 'bg-green-100 text-green-800'],
  };
  const [label, cls] = map[status];
  return <Badge className={cls}>{label}</Badge>;
}

export function TruckBadge({ status }: { status: TruckStatus }) {
  const map: Record<TruckStatus, [string, string]> = {
    ready: ['Ready', 'bg-green-100 text-green-800'],
    needs_review: ['Needs Review', 'bg-amber-100 text-amber-800'],
    in_repair: ['In Repair', 'bg-blue-100 text-blue-800'],
    out_of_service: ['OUT OF SERVICE', 'bg-red-600 text-white'],
    ready_for_release: ['Ready for Release', 'bg-teal-100 text-teal-800'],
  };
  const [label, cls] = map[status];
  return <Badge className={cls}>{label}</Badge>;
}

export function PriorityBadge({ priority }: { priority: Priority }) {
  const map: Record<Priority, [string, string]> = {
    low: ['Low', 'bg-slate-100 text-slate-600'],
    medium: ['Medium', 'bg-amber-100 text-amber-800'],
    high: ['High', 'bg-red-100 text-red-800'],
  };
  const [label, cls] = map[priority];
  return <Badge className={cls}>{label}</Badge>;
}

export function DemoChip() {
  return (
    <Badge className="border border-amber-300 bg-amber-50 text-amber-700 tracking-wide">
      {branding.demoLabel}
    </Badge>
  );
}

/* ---------- Progress bar ---------- */

export function ProgressBar({
  value,
  className = '',
}: {
  value: number; // 0..100
  className?: string;
}) {
  return (
    <div className={`h-2 w-full overflow-hidden rounded-full bg-slate-200 ${className}`}>
      <div
        className="h-full rounded-full bg-[var(--brand)] transition-all duration-300"
        style={{ width: `${Math.min(100, Math.max(0, value))}%` }}
      />
    </div>
  );
}

/* ---------- Modal ---------- */

export function Modal({
  open,
  onClose,
  title,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title?: string;
  children: ReactNode;
}) {
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-4 sm:items-center"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-2xl bg-white p-5 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        {title && <h3 className="mb-3 text-lg font-bold text-slate-900">{title}</h3>}
        {children}
      </div>
    </div>
  );
}

/* ---------- Empty state ---------- */

export function EmptyState({
  icon,
  text,
}: {
  icon?: ReactNode;
  text: string;
}) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-slate-300 bg-white/60 px-4 py-10 text-center">
      {icon && <div className="text-slate-300">{icon}</div>}
      <p className="text-sm text-slate-500">{text}</p>
    </div>
  );
}

/* ---------- Summary row ---------- */

export function SummaryRow({
  label,
  value,
  valueClass = 'text-slate-900',
}: {
  label: string;
  value: ReactNode;
  valueClass?: string;
}) {
  return (
    <div className="flex items-center justify-between gap-4 border-b border-slate-100 py-2.5 last:border-b-0">
      <span className="text-sm text-slate-500">{label}</span>
      <span className={`text-right text-sm font-semibold ${valueClass}`}>{value}</span>
    </div>
  );
}

export function SectionTitle({
  children,
  action,
}: {
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="mb-2 mt-6 flex items-center justify-between first:mt-0">
      <h2 className="text-base font-bold text-slate-900">{children}</h2>
      {action}
    </div>
  );
}
