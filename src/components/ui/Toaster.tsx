import { useEffect } from 'react';
import { useUiStore } from '@/stores/uiStore';
import { cn } from '@/lib/cn';

const DURATION_MS = 6000;

export function Toaster() {
  const toasts = useUiStore((s) => s.toasts);
  const dismiss = useUiStore((s) => s.dismissToast);

  useEffect(() => {
    if (toasts.length === 0) return;
    const timers = toasts.map((t) => setTimeout(() => dismiss(t.id), DURATION_MS));
    return () => timers.forEach(clearTimeout);
  }, [toasts, dismiss]);

  if (toasts.length === 0) return null;

  return (
    <div
      className="pointer-events-none fixed inset-x-0 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-50 flex flex-col items-center gap-2 px-4 sm:bottom-6"
      role="status"
      aria-live="polite"
    >
      {toasts.map((t) => (
        <div
          key={t.id}
          className={cn(
            'pointer-events-auto flex w-full max-w-sm items-center justify-between gap-3',
            'rounded-xl px-4 py-3 text-sm shadow-lg',
            t.tone === 'error'
              ? 'bg-[var(--color-spend)] text-white'
              : t.tone === 'success'
                ? 'bg-[var(--color-income)] text-white'
                : 'bg-[var(--color-ink)] text-[var(--color-surface)]',
          )}
        >
          <span className="grow">{t.message}</span>
          {t.action && (
            <button
              type="button"
              className="shrink-0 font-semibold underline underline-offset-2"
              onClick={() => {
                t.action?.run();
                dismiss(t.id);
              }}
            >
              {t.action.label}
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
