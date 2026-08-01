import { useEffect, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { cn } from '@/lib/cn';

interface Props {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  footer?: ReactNode;
  /** Wide sheets centre as a dialog on desktop instead of filling the width. */
  size?: 'md' | 'lg';
}

/**
 * Bottom sheet on phones, centred dialog on wide screens.
 *
 * Uses <dialog> so focus trapping, Escape handling and the top layer come from
 * the platform rather than from hand-rolled key handlers.
 */
export function Sheet({ open, onClose, title, children, footer, size = 'md' }: Props) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    else if (!open && el.open) el.close();
  }, [open]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const handleCancel = (e: Event) => {
      e.preventDefault();
      onClose();
    };
    el.addEventListener('cancel', handleCancel);
    return () => el.removeEventListener('cancel', handleCancel);
  }, [onClose]);

  return (
    <dialog
      ref={ref}
      aria-label={title}
      onClick={(e) => {
        // Clicking the backdrop (the dialog element itself) dismisses.
        if (e.target === ref.current) onClose();
      }}
      className={cn(
        'backdrop:bg-black/40 bg-transparent p-0 m-0 max-w-none max-h-none w-full h-full',
        'open:flex items-end sm:items-center justify-center',
      )}
    >
      <div
        className={cn(
          'w-full bg-[var(--color-surface)] text-[var(--color-ink)] flex flex-col',
          'rounded-t-3xl sm:rounded-2xl shadow-2xl max-h-[92dvh] safe-bottom',
          size === 'lg' ? 'sm:max-w-2xl' : 'sm:max-w-md',
        )}
      >
        <header className="flex items-center justify-between gap-3 px-4 py-3 border-b border-[var(--color-line)] shrink-0">
          <h2 className="text-base font-semibold">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="p-2 -mr-2 rounded-lg text-[var(--color-ink-3)] hover:bg-[var(--color-surface-2)]"
          >
            <X size={18} aria-hidden />
          </button>
        </header>

        <div className="overflow-y-auto px-4 py-4 grow">{children}</div>

        {footer && (
          <footer className="px-4 py-3 border-t border-[var(--color-line)] shrink-0">{footer}</footer>
        )}
      </div>
    </dialog>
  );
}
