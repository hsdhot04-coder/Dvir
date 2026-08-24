import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { SignaturePanel } from '@/components/SignaturePanel';
import { useSettings } from '@/hooks/useAppData';
import { useUiStore } from '@/stores/uiStore';
import * as ticketsRepo from '@/db/repositories/tickets';
import type { Ticket } from '@/domain/types';
import { now } from '@/lib/id';

/**
 * Signature 3 of the DVIR flow: the driver's review of completed repairs,
 * taken before the next trip. Rendered on both the ticket and the originating
 * DVIR, because the next-morning driver may arrive from either screen.
 */
export function ReviewSignoff({ ticket }: { ticket: Ticket }) {
  const settings = useSettings();
  const toast = useUiStore((s) => s.toast);
  const [name, setName] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (ticket.status !== 'completed') return null;
  const signerName = name ?? settings?.driverName ?? '';

  const sign = async () => {
    setBusy(true);
    try {
      await ticketsRepo.review(ticket.id, { name: signerName, signedAt: now() });
      toast('Repairs reviewed — ticket closed.', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not sign off.', 'error');
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <SignaturePanel
        attestation="I certify that the reported defects have been repaired or that repairs were not needed, and the vehicle is safe to operate."
        name={signerName}
        onChange={setName}
        label="Driver review — sign with your full name"
      />
      <Button size="lg" onClick={sign} disabled={busy || !signerName.trim()}>
        {busy ? 'Saving…' : 'Sign off on repairs'}
      </Button>
    </div>
  );
}
