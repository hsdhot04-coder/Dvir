import type { Millis } from './dates';
import { itemLabel } from './checklist';
import type { DefectResolution, Signature, Ticket, TicketDefect } from './types';

/**
 * Pure ticket state transitions.
 *
 * Every function returns a NEW ticket and throws on an illegal transition —
 * the repository catches nothing, so a UI bug that tries to certify twice
 * surfaces as a loud error instead of silently rewriting a signed record.
 */

export type CertifyCheck = { ok: true } | { ok: false; missing: string[] };

/** A ticket can be certified only once every defect has a resolution. */
export function canCertify(ticket: Ticket): CertifyCheck {
  if (ticket.status !== 'open') return { ok: false, missing: [] };
  const missing = ticket.defects.filter((d) => !d.resolution).map((d) => d.itemId);
  return missing.length === 0 ? { ok: true } : { ok: false, missing };
}

/** Record the mechanic's call on one defect. Allowed only while open. */
export function resolveDefect(
  ticket: Ticket,
  itemId: string,
  unit: TicketDefect['unit'],
  resolution: DefectResolution | undefined,
  mechanicNote?: string,
): Ticket {
  if (ticket.status !== 'open') {
    throw new Error(`Cannot edit defects on a ${ticket.status} ticket.`);
  }
  const at = ticket.defects.findIndex((d) => d.itemId === itemId && d.unit === unit);
  if (at === -1) throw new Error(`No ${itemLabel(itemId)} defect on this ticket.`);
  const defects = ticket.defects.map((d, i) =>
    i === at ? { ...d, resolution, mechanicNote: mechanicNote?.trim() || undefined } : d,
  );
  return { ...ticket, defects };
}

/**
 * The mechanic's certification — signature 2 of the DVIR flow. Completes the
 * ticket and stands for "repairs made or not needed; the vehicle is safe",
 * which is also why it clears the out-of-service flag.
 */
export function certify(ticket: Ticket, signature: Signature, at: Millis): Ticket {
  if (ticket.status !== 'open') {
    throw new Error(`Only an open ticket can be certified (this one is ${ticket.status}).`);
  }
  const check = canCertify(ticket);
  if (!check.ok) {
    const names = check.missing.map(itemLabel).join(', ');
    throw new Error(`Every defect needs a resolution before certifying. Missing: ${names}.`);
  }
  if (!signature.name.trim()) throw new Error('Type your name to certify the repairs.');
  return {
    ...ticket,
    status: 'completed',
    outOfService: false,
    mechanicSignature: { name: signature.name.trim(), signedAt: signature.signedAt },
    completedAt: at,
  };
}

/**
 * The driver's review of the completed repairs — signature 3, taken before the
 * next trip. Closes the ticket.
 */
export function review(ticket: Ticket, signature: Signature, at: Millis): Ticket {
  if (ticket.status !== 'completed') {
    throw new Error(`Only a completed ticket can be reviewed (this one is ${ticket.status}).`);
  }
  if (!signature.name.trim()) throw new Error('Type your name to sign off on the repairs.');
  return {
    ...ticket,
    status: 'closed',
    reviewSignature: { name: signature.name.trim(), signedAt: signature.signedAt },
    closedAt: at,
  };
}

/** Flip the out-of-service tag. Only meaningful while the shop still has it. */
export function setOutOfService(ticket: Ticket, outOfService: boolean): Ticket {
  if (ticket.status !== 'open') {
    throw new Error(`Cannot change out-of-service on a ${ticket.status} ticket.`);
  }
  return { ...ticket, outOfService };
}

/**
 * Queue order for the shop: out-of-service units first (they are blocking a
 * route), then oldest first — nothing should quietly age at the bottom.
 */
export function compareQueue(a: Ticket, b: Ticket): number {
  if (a.outOfService !== b.outOfService) return a.outOfService ? -1 : 1;
  return a.openedAt - b.openedAt;
}
