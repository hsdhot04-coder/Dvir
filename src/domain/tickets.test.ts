import { describe, expect, it } from 'vitest';
import {
  canCertify,
  certify,
  compareQueue,
  resolveDefect,
  review,
  setOutOfService,
} from './tickets';
import { makeSignature, makeTicket, makeTicketDefect, T0 } from '@/test/factories';

const mechanic = makeSignature({ name: 'Max Mechanic' });

describe('canCertify', () => {
  it('lists the defects still missing a resolution', () => {
    const ticket = makeTicket({
      defects: [
        makeTicketDefect({ resolution: 'repaired' }),
        makeTicketDefect({ itemId: 'lights-stop' }),
      ],
    });
    expect(canCertify(ticket)).toEqual({ ok: false, missing: ['lights-stop'] });
  });

  it('passes once every defect is resolved', () => {
    const ticket = makeTicket({
      defects: [makeTicketDefect({ resolution: 'no-repair-needed' })],
    });
    expect(canCertify(ticket)).toEqual({ ok: true });
  });

  it('never says ok for a ticket that is not open', () => {
    const ticket = makeTicket({
      status: 'completed',
      defects: [makeTicketDefect({ resolution: 'repaired' })],
    });
    expect(canCertify(ticket).ok).toBe(false);
  });
});

describe('resolveDefect', () => {
  it('annotates the matching defect and leaves the rest alone', () => {
    const ticket = makeTicket({
      defects: [makeTicketDefect(), makeTicketDefect({ itemId: 'lights-stop' })],
    });
    const next = resolveDefect(ticket, 'lights-stop', 'vehicle', 'repaired', ' new lamp ');
    expect(next.defects[1]).toEqual({
      itemId: 'lights-stop',
      unit: 'vehicle',
      resolution: 'repaired',
      mechanicNote: 'new lamp',
    });
    expect(next.defects[0]!.resolution).toBeUndefined();
    // Original untouched.
    expect(ticket.defects[1]!.resolution).toBeUndefined();
  });

  it('can clear a resolution again while open', () => {
    const ticket = makeTicket({ defects: [makeTicketDefect({ resolution: 'repaired' })] });
    const next = resolveDefect(ticket, 'brakes-service', 'vehicle', undefined);
    expect(next.defects[0]!.resolution).toBeUndefined();
  });

  it('throws for an unknown defect or a non-open ticket', () => {
    expect(() => resolveDefect(makeTicket(), 'tires', 'vehicle', 'repaired')).toThrow(/No /);
    const done = makeTicket({ status: 'completed' });
    expect(() => resolveDefect(done, 'brakes-service', 'vehicle', 'repaired')).toThrow(/completed/);
  });
});

describe('certify', () => {
  it('completes the ticket, signs it and clears out-of-service', () => {
    const ticket = makeTicket({
      outOfService: true,
      defects: [makeTicketDefect({ resolution: 'repaired' })],
    });
    const next = certify(ticket, mechanic, T0 + 1000);
    expect(next.status).toBe('completed');
    expect(next.outOfService).toBe(false);
    expect(next.mechanicSignature).toEqual({ name: 'Max Mechanic', signedAt: T0 });
    expect(next.completedAt).toBe(T0 + 1000);
  });

  it('refuses with unresolved defects, naming them', () => {
    const ticket = makeTicket({ defects: [makeTicketDefect()] });
    expect(() => certify(ticket, mechanic, T0)).toThrow(/Service brakes/);
  });

  it('refuses a blank signature and a non-open ticket', () => {
    const ready = makeTicket({ defects: [makeTicketDefect({ resolution: 'repaired' })] });
    expect(() => certify(ready, makeSignature({ name: '  ' }), T0)).toThrow(/name/);
    expect(() => certify({ ...ready, status: 'closed' }, mechanic, T0)).toThrow(/closed/);
  });
});

describe('review', () => {
  it('closes a completed ticket with the driver signature', () => {
    const completed = certify(
      makeTicket({ defects: [makeTicketDefect({ resolution: 'repaired' })] }),
      mechanic,
      T0,
    );
    const closed = review(completed, makeSignature({ name: 'Dana Driver' }), T0 + 2000);
    expect(closed.status).toBe('closed');
    expect(closed.reviewSignature!.name).toBe('Dana Driver');
    expect(closed.closedAt).toBe(T0 + 2000);
  });

  it('refuses open and closed tickets, and blank names', () => {
    expect(() => review(makeTicket(), makeSignature(), T0)).toThrow(/open/);
    const completed = makeTicket({ status: 'completed' });
    expect(() => review(completed, makeSignature({ name: '' }), T0)).toThrow(/name/);
    const closed = makeTicket({ status: 'closed' });
    expect(() => review(closed, makeSignature(), T0)).toThrow(/closed/);
  });
});

describe('the full open → completed → closed path', () => {
  it('walks cleanly through resolve, certify, review', () => {
    let ticket = makeTicket({
      defects: [makeTicketDefect(), makeTicketDefect({ itemId: 'lights-stop' })],
    });
    ticket = resolveDefect(ticket, 'brakes-service', 'vehicle', 'repaired', 'adjusted');
    ticket = resolveDefect(ticket, 'lights-stop', 'vehicle', 'no-repair-needed', 'tested fine');
    ticket = certify(ticket, mechanic, T0 + 1);
    ticket = review(ticket, makeSignature({ name: 'Dana Driver' }), T0 + 2);

    expect(ticket.status).toBe('closed');
    expect(ticket.mechanicSignature).toBeDefined();
    expect(ticket.reviewSignature).toBeDefined();
    expect(ticket.defects.every((d) => d.resolution)).toBe(true);
  });
});

describe('setOutOfService', () => {
  it('toggles only while open', () => {
    expect(setOutOfService(makeTicket(), true).outOfService).toBe(true);
    expect(() => setOutOfService(makeTicket({ status: 'completed' }), true)).toThrow(/completed/);
  });
});

describe('compareQueue', () => {
  it('puts out-of-service first, then oldest first', () => {
    const oosNew = makeTicket({ outOfService: true, openedAt: T0 + 500 });
    const oldOpen = makeTicket({ openedAt: T0 });
    const newOpen = makeTicket({ openedAt: T0 + 100 });
    const sorted = [newOpen, oosNew, oldOpen].sort(compareQueue);
    expect(sorted).toEqual([oosNew, oldOpen, newOpen]);
  });
});
