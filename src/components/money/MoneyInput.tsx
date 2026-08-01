import { forwardRef } from 'react';
import { cn } from '@/lib/cn';

interface Props {
  value: string;
  onChange: (v: string) => void;
  currencySymbol?: string;
  autoFocus?: boolean;
  'aria-label'?: string;
}

/**
 * Large amount entry.
 *
 * inputMode="decimal" rather than type="number": it brings up the numeric
 * keypad on both iOS and Android without the desktop spinner arrows, and it
 * does not silently discard input the browser considers malformed mid-typing.
 */
export const MoneyInput = forwardRef<HTMLInputElement, Props>(function MoneyInput(
  { value, onChange, currencySymbol = '$', autoFocus, ...rest },
  ref,
) {
  return (
    <div className="flex items-center justify-center gap-1 py-2">
      <span className="text-3xl font-light text-[var(--color-ink-3)]">{currencySymbol}</span>
      {/* Autofocus is deliberate: this sheet exists to capture one amount, and
          landing on the keypad is the difference between a 5-second entry and a
          15-second one. */}
      <input
        ref={ref}
        autoFocus={autoFocus}
        inputMode="decimal"
        enterKeyHint="done"
        placeholder="0.00"
        value={value}
        onChange={(e) => {
          // Permit only digits and a single decimal separator, capped at two
          // decimal places. Rejecting the keystroke keeps the field's value and
          // the parsed amount in sync at all times.
          const next = e.target.value.replace(/[^\d.]/g, '');
          const parts = next.split('.');
          if (parts.length > 2) return;
          if (parts[1] && parts[1].length > 2) return;
          onChange(next);
        }}
        className={cn(
          'w-full max-w-[10ch] bg-transparent text-center text-5xl font-light tnum',
          'text-[var(--color-ink)] placeholder:text-[var(--color-ink-3)] outline-none',
        )}
        {...rest}
      />
    </div>
  );
});
