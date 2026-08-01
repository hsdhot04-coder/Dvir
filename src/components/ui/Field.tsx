import type { InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from 'react';
import { useId } from 'react';
import { cn } from '@/lib/cn';

const CONTROL =
  'w-full rounded-xl border border-[var(--color-line)] bg-[var(--color-surface)] ' +
  'px-3 py-2.5 text-[16px] text-[var(--color-ink)] placeholder:text-[var(--color-ink-3)] ' +
  'min-h-[44px] transition-colors focus:border-[var(--color-brand)]';
// 16px font size is deliberate: anything smaller makes iOS Safari zoom on focus.

interface LabelledProps {
  label?: string;
  hint?: ReactNode;
  error?: string;
  className?: string;
}

export function Field({
  label,
  hint,
  error,
  className,
  children,
  htmlFor,
}: LabelledProps & { children: ReactNode; htmlFor?: string }) {
  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      {label && (
        <label htmlFor={htmlFor} className="text-sm font-medium text-[var(--color-ink-2)]">
          {label}
        </label>
      )}
      {children}
      {error ? (
        <p className="text-xs text-[var(--color-spend)]">{error}</p>
      ) : hint ? (
        <p className="text-xs text-[var(--color-ink-3)]">{hint}</p>
      ) : null}
    </div>
  );
}

export function TextInput({
  label,
  hint,
  error,
  className,
  ...rest
}: LabelledProps & InputHTMLAttributes<HTMLInputElement>) {
  const id = useId();
  return (
    <Field label={label} hint={hint} error={error} className={className} htmlFor={id}>
      <input
        id={id}
        className={cn(CONTROL, error && 'border-[var(--color-spend)]')}
        aria-invalid={error ? true : undefined}
        {...rest}
      />
    </Field>
  );
}

export function Select({
  label,
  hint,
  error,
  className,
  children,
  ...rest
}: LabelledProps & SelectHTMLAttributes<HTMLSelectElement>) {
  const id = useId();
  return (
    <Field label={label} hint={hint} error={error} className={className} htmlFor={id}>
      <select id={id} className={cn(CONTROL, 'appearance-none pr-8')} {...rest}>
        {children}
      </select>
    </Field>
  );
}

export function TextArea({
  label,
  hint,
  error,
  className,
  ...rest
}: LabelledProps & TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const id = useId();
  return (
    <Field label={label} hint={hint} error={error} className={className} htmlFor={id}>
      <textarea id={id} className={cn(CONTROL, 'min-h-[80px] resize-y')} {...rest} />
    </Field>
  );
}
