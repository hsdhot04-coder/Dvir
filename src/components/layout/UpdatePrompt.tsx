import { useRegisterSW } from 'virtual:pwa-register/react';
import { Button } from '@/components/ui/Button';

/**
 * Service-worker update banner.
 *
 * Registration type is 'prompt' rather than 'autoUpdate' on purpose: silently
 * swapping the app out from under someone who is mid-way through entering a
 * transaction is user-hostile, and a reload at the wrong moment loses the form.
 */
export function UpdatePrompt() {
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW({ immediate: true });

  if (!needRefresh) return null;

  return (
    <div className="sticky top-0 z-40 flex items-center justify-between gap-3 border-b border-[var(--color-line)] bg-[var(--color-brand)] px-4 py-2.5 text-sm text-white">
      <span>A new version is ready.</span>
      <div className="flex shrink-0 gap-2">
        <Button size="sm" variant="ghost" className="text-white/80" onClick={() => setNeedRefresh(false)}>
          Later
        </Button>
        <Button size="sm" variant="secondary" onClick={() => void updateServiceWorker(true)}>
          Reload
        </Button>
      </div>
    </div>
  );
}
