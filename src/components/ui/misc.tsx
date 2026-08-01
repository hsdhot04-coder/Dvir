import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';
import { formatMoney } from '@/domain/money';
import type { Minor } from '@/domain/types';

export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={cn(
        'rounded-2xl border border-[var(--color-line)] bg-[var(--color-surface)] p-4',
        className,
      )}
    >
      {children}
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  body,
  action,
}: {
  icon?: ReactNode;
  title: string;
  body?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 px-6 py-14 text-center">
      {icon && <div className="text-[var(--color-ink-3)]">{icon}</div>}
      <h3 className="text-base font-semibold">{title}</h3>
      {body && <p className="max-w-xs text-sm text-[var(--color-ink-2)]">{body}</p>}
      {action}
    </div>
  );
}

export function Badge({
  children,
  tone = 'neutral',
  className,
}: {
  children: ReactNode;
  tone?: 'neutral' | 'brand' | 'warn' | 'danger' | 'good';
  className?: string;
}) {
  const tones = {
    neutral: 'bg-[var(--color-surface-3)] text-[var(--color-ink-2)]',
    brand: 'bg-[var(--color-brand)]/15 text-[var(--color-brand-ink)]',
    warn: 'bg-[var(--color-warn)]/15 text-[var(--color-warn)]',
    danger: 'bg-[var(--color-spend)]/15 text-[var(--color-spend)]',
    good: 'bg-[var(--color-income)]/15 text-[var(--color-income)]',
  };
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium',
        tones[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

/** Signed money, coloured by direction. */
export function Amount({
  minor,
  currency = 'USD',
  className,
  showSign = true,
}: {
  minor: Minor;
  currency?: string;
  className?: string;
  showSign?: boolean;
}) {
  const isIncome = minor > 0;
  return (
    <span
      className={cn(
        'tnum font-medium',
        isIncome ? 'text-[var(--color-income)]' : 'text-[var(--color-ink)]',
        className,
      )}
    >
      {formatMoney(minor, { currency, signDisplay: showSign ? 'auto' : 'never' })}
    </span>
  );
}

export function ProgressBar({
  ratio,
  tone = 'brand',
  className,
}: {
  ratio: number;
  tone?: 'brand' | 'warn' | 'danger';
  className?: string;
}) {
  const pct = Math.min(100, Math.max(0, ratio * 100));
  const colors = {
    brand: 'bg-[var(--color-brand)]',
    warn: 'bg-[var(--color-warn)]',
    danger: 'bg-[var(--color-spend)]',
  };
  return (
    <div
      className={cn('h-2 w-full overflow-hidden rounded-full bg-[var(--color-surface-3)]', className)}
      role="progressbar"
      aria-valuenow={Math.round(pct)}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <div className={cn('h-full rounded-full transition-[width]', colors[tone])} style={{ width: `${pct}%` }} />
    </div>
  );
}

export function SectionTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3 px-1 pb-2">
      <h2 className="text-sm font-semibold uppercase tracking-wide text-[var(--color-ink-3)]">
        {children}
      </h2>
      {action}
    </div>
  );
}
