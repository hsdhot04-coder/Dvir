import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DvirDb } from './db';
import { ensureSeeded, seedId, SEED_VEHICLES } from './seed';
import { loadDemoData } from './demoData';
import * as inspectionsRepo from './repositories/inspections';
import * as ticketsRepo from './repositories/tickets';
import { DraftValidationError } from './repositories/inspections';
import { makeDraft, makeSignature } from '@/test/factories';

let db: DvirDb;
let counter = 0;

beforeEach(async () => {
  db = new DvirDb(`db-test-${counter++}`);
  await db.open();
  await ensureSeeded(db);
});

afterEach(async () => {
  await db.delete();
});

describe('ensureSeeded', () => {
  it('creates settings and the sample fleet exactly once', async () => {
    expect(await db.vehicles.count()).toBe(SEED_VEHICLES.length);
    expect(await db.settings.get('singleton')).toBeDefined();

    // Second run is a no-op.
    await ensureSeeded(db);
    expect(await db.vehicles.count()).toBe(SEED_VEHICLES.length);
  });

  it('does not resurrect the sample fleet after a wipe-and-restore left vehicles', async () => {
    await db.vehicles.clear();
    await db.vehicles.put({
      id: 'mine',
      unitNumber: '900',
      kind: 'tractor',
      outOfService: false,
      createdAt: 1,
      updatedAt: 1,
    });
    await ensureSeeded(db);
    expect(await db.vehicles.count()).toBe(1);
  });
});

describe('inspections.submit', () => {
  it('writes only the inspection on the clean path', async () => {
    const inspection = await inspectionsRepo.submit(
      makeDraft({ vehicleId: seedId(101) }),
      makeSignature(),
      db,
    );
    expect(inspection.condition).toBe('satisfactory');
    expect(inspection.ticketId).toBeUndefined();
    expect(await db.inspections.count()).toBe(1);
    expect(await db.tickets.count()).toBe(0);
  });

  it('writes inspection + open ticket + odometer in one go on the defect path', async () => {
    const inspection = await inspectionsRepo.submit(
      makeDraft({
        vehicleId: seedId(101),
        odometer: 190_000,
        defects: [{ itemId: 'brakes-service', unit: 'vehicle', note: 'pulls left' }],
      }),
      makeSignature(),
      db,
    );

    const ticket = await db.tickets.get(inspection.ticketId!);
    expect(ticket).toMatchObject({
      status: 'open',
      inspectionId: inspection.id,
      vehicleId: seedId(101),
    });
    expect(ticket!.defects).toEqual(inspection.defects);

    const vehicle = await db.vehicles.get(seedId(101));
    expect(vehicle!.odometer).toBe(190_000);
  });

  it('never rolls an odometer backwards', async () => {
    await inspectionsRepo.submit(
      makeDraft({ vehicleId: seedId(101), odometer: 100 }),
      makeSignature(),
      db,
    );
    const vehicle = await db.vehicles.get(seedId(101));
    expect(vehicle!.odometer).toBe(182_400); // the seeded reading is higher
  });

  it('rejects an invalid draft without writing anything', async () => {
    await expect(
      inspectionsRepo.submit(makeDraft({ vehicleId: '' }), makeSignature(), db),
    ).rejects.toBeInstanceOf(DraftValidationError);
    expect(await db.inspections.count()).toBe(0);
  });
});

describe('tickets repository', () => {
  async function openTicket() {
    const inspection = await inspectionsRepo.submit(
      makeDraft({
        vehicleId: seedId(102),
        defects: [{ itemId: 'brakes-service', unit: 'vehicle' }],
      }),
      makeSignature(),
      db,
    );
    return (await db.tickets.get(inspection.ticketId!))!;
  }

  it('mirrors out-of-service onto the vehicle and back off on certify', async () => {
    const ticket = await openTicket();

    await ticketsRepo.setOutOfService(ticket.id, true, db);
    expect((await db.vehicles.get(seedId(102)))!.outOfService).toBe(true);
    expect((await db.tickets.get(ticket.id))!.outOfService).toBe(true);

    await ticketsRepo.resolveDefect(ticket.id, 'brakes-service', 'vehicle', 'repaired', 'fixed', db);
    await ticketsRepo.certify(ticket.id, makeSignature({ name: 'Max Mechanic' }), db);

    const certified = (await db.tickets.get(ticket.id))!;
    expect(certified.status).toBe('completed');
    expect(certified.outOfService).toBe(false);
    expect((await db.vehicles.get(seedId(102)))!.outOfService).toBe(false);
  });

  it('refuses to certify with unresolved defects and persists nothing', async () => {
    const ticket = await openTicket();
    await expect(ticketsRepo.certify(ticket.id, makeSignature(), db)).rejects.toThrow(/resolution/);
    expect((await db.tickets.get(ticket.id))!.status).toBe('open');
  });

  it('review closes a completed ticket', async () => {
    const ticket = await openTicket();
    await ticketsRepo.resolveDefect(ticket.id, 'brakes-service', 'vehicle', 'repaired', undefined, db);
    await ticketsRepo.certify(ticket.id, makeSignature({ name: 'Max Mechanic' }), db);
    await ticketsRepo.review(ticket.id, makeSignature({ name: 'Dana Driver' }), db);

    const closed = (await db.tickets.get(ticket.id))!;
    expect(closed.status).toBe('closed');
    expect(closed.reviewSignature!.name).toBe('Dana Driver');
  });

  it('orders the open queue out-of-service first, then oldest', async () => {
    const first = await openTicket();
    const second = await openTicket();
    await ticketsRepo.setOutOfService(second.id, true, db);

    const queue = await ticketsRepo.openQueue(db);
    expect(queue.map((t) => t.id)).toEqual([second.id, first.id]);
  });
});

describe('demo data', () => {
  it('produces the three advertised scenarios', async () => {
    await loadDemoData(db);

    const inspections = await db.inspections.toArray();
    expect(inspections).toHaveLength(3);
    expect(inspections.filter((i) => i.condition === 'satisfactory')).toHaveLength(1);

    const open = await ticketsRepo.openQueue(db);
    expect(open).toHaveLength(1);
    expect(open[0]!.vehicleId).toBe(seedId(102));

    const history = await ticketsRepo.history(db);
    expect(history).toHaveLength(1);
    expect(history[0]!.status).toBe('completed');
    expect(history[0]!.mechanicSignature).toBeDefined();
  });
});
