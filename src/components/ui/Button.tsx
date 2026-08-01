import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { cn } from '@/lib/cn';

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';
type Size = 'sm' | 'md' | 'lg';

interface Props extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  children?: ReactNode;
}

const VARIANTS: Record<Variant, string> = {
  primary: 'bg-[var(--color-brand)] text-white hover:opacity-90 active:opacity-80',
  secondary:
    'bg-[var(--color-surface-2)] text-[var(--color-ink)] border border-[var(--color-line)] hover:bg-[var(--color-surface-3)]',
  ghost: 'text-[var(--color-ink-2)] hover:bg-[var(--color-surface-2)]',
  danger: 'bg-[var(--color-spend)] text-white hover:opacity-90',
};

const SIZES: Record<Size, string> = {
  // 44px min height on md/lg: the iOS touch-target floor.
  sm: 'text-sm px-3 py-1.5 rounded-lg min-h-[34px]',
  md: 'text-sm px-4 py-2.5 rounded-xl min-h-[44px]',
  lg: 'text-base px-5 py-3.5 rounded-2xl min-h-[52px] font-medium',
};

export function Button({ variant = 'primary', size = 'md', className, ...rest }: Props) {
  return (
    <button
      type="button"
      className={cn(
        'inline-flex items-center justify-center gap-2 font-medium transition-colors',
        'disabled:opacity-40 disabled:pointer-events-none select-none',
        VARIANTS[variant],
        SIZES[size],
        className,
      )}
      {...rest}
    />
  );
}
