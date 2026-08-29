import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { createTenant, dvirPayload, login, prisma } from './factories.js';

const app = createApp();

describe('DVIR integrity rules', () => {
  it('prevents duplicate submission when an offline client retries', async () => {
    const t = await createTenant('Offline Co');
    const token = await login(app, t.driver.email);
    const payload = dvirPayload(t.truck.id, { defect: true, idempotencyKey: 'device-abc-0001' });

    const first = await request(app)
      .post('/api/v1/inspect/dvir')
      .set('authorization', `Bearer ${token}`)
      .send(payload);
    const retry = await request(app)
      .post('/api/v1/inspect/dvir')
      .set('authorization', `Bearer ${token}`)
      .send(payload);

    expect(first.status).toBe(201);
    expect(retry.status).toBe(200); // the original record, not a new one
    expect(retry.body.data.id).toBe(first.body.data.id);
    expect(await prisma.dvir.count({ where: { companyId: t.company.id } })).toBe(1);
    expect(await prisma.workOrder.count({ where: { companyId: t.company.id } })).toBe(1);
  });

  it('refuses a defective item with no description', async () => {
    const t = await createTenant('Validation Co');
    const token = await login(app, t.driver.email);

    const res = await request(app)
      .post('/api/v1/inspect/dvir')
      .set('authorization', `Bearer ${token}`)
      .send({
        truckId: t.truck.id,
        odometer: 1000,
        items: [{ key: 'tires', label: 'Tires / Wheels', result: 'DEFECTIVE' }],
      });

    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(await prisma.dvir.count()).toBe(0);
  });

  it('records a submitted DVIR that a driver can no longer edit once locked', async () => {
    const t = await createTenant('Locking Co');
    const token = await login(app, t.driver.email);
    const submitted = await request(app)
      .post('/api/v1/inspect/dvir')
      .set('authorization', `Bearer ${token}`)
      .send(dvirPayload(t.truck.id));

    // Age the submission past the correction window.
    await prisma.dvir.update({
      where: { id: submitted.body.data.id },
      data: { submittedAt: new Date(Date.now() - 60 * 60_000) },
    });

    const { assertEditable } = await import('../src/modules/inspect/inspect.service.js');
    const dvir = await prisma.dvir.findUniqueOrThrow({ where: { id: submitted.body.data.id } });
    expect(() => assertEditable(dvir, t.driver.id)).toThrowError(/no longer be edited/i);
  });

  it('voids rather than deletes a DVIR, keeping the record and auditing it', async () => {
    const t = await createTenant('Void Co');
    const driverToken = await login(app, t.driver.email);
    const managerToken = await login(app, t.manager.email);

    const submitted = await request(app)
      .post('/api/v1/inspect/dvir')
      .set('authorization', `Bearer ${driverToken}`)
      .send(dvirPayload(t.truck.id));

    const res = await request(app)
      .post(`/api/v1/inspect/dvir/${submitted.body.data.id}/void`)
      .set('authorization', `Bearer ${managerToken}`)
      .send({ reason: 'Submitted against the wrong unit.' });

    expect(res.status).toBe(200);
    const stored = await prisma.dvir.findUnique({ where: { id: submitted.body.data.id } });
    expect(stored).toBeTruthy(); // never destroyed
    expect(stored!.status).toBe('VOIDED');
    expect(stored!.voidReason).toContain('wrong unit');

    const audit = await prisma.auditLog.findFirst({
      where: { action: 'DVIR_VOIDED', objectId: submitted.body.data.id },
    });
    expect(audit).toBeTruthy();
  });

  it('a driver cannot void a DVIR', async () => {
    const t = await createTenant('Void Perm Co');
    const token = await login(app, t.driver.email);
    const submitted = await request(app)
      .post('/api/v1/inspect/dvir')
      .set('authorization', `Bearer ${token}`)
      .send(dvirPayload(t.truck.id));

    const res = await request(app)
      .post(`/api/v1/inspect/dvir/${submitted.body.data.id}/void`)
      .set('authorization', `Bearer ${token}`)
      .send({ reason: 'Changed my mind.' });
    expect(res.status).toBe(403);
  });

  it('rolls the whole submission back if any part fails', async () => {
    const t = await createTenant('Atomic Co');
    const token = await login(app, t.driver.email);

    // A non-existent truck must leave nothing behind.
    const res = await request(app)
      .post('/api/v1/inspect/dvir')
      .set('authorization', `Bearer ${token}`)
      .send(dvirPayload('00000000-0000-4000-8000-00000000dead', { defect: true }));

    expect(res.status).toBe(404);
    expect(await prisma.dvir.count()).toBe(0);
    expect(await prisma.defect.count()).toBe(0);
    expect(await prisma.workOrder.count()).toBe(0);
  });

  it('gives each company its own DVIR numbering sequence', async () => {
    const a = await createTenant('Numbering A');
    const b = await createTenant('Numbering B');
    const ta = await login(app, a.driver.email);
    const tb = await login(app, b.driver.email);

    const a1 = await request(app).post('/api/v1/inspect/dvir').set('authorization', `Bearer ${ta}`).send(dvirPayload(a.truck.id));
    const a2 = await request(app).post('/api/v1/inspect/dvir').set('authorization', `Bearer ${ta}`).send(dvirPayload(a.truck.id));
    const b1 = await request(app).post('/api/v1/inspect/dvir').set('authorization', `Bearer ${tb}`).send(dvirPayload(b.truck.id));

    expect(a1.body.data.dvirNumber).toMatch(/-0000001$/);
    expect(a2.body.data.dvirNumber).toMatch(/-0000002$/);
    expect(b1.body.data.dvirNumber).toMatch(/-0000001$/);
  });

  it('a second mechanic cannot steal a claimed job', async () => {
    const t = await createTenant('Claim Race Co');
    const driverToken = await login(app, t.driver.email);
    await request(app)
      .post('/api/v1/inspect/dvir')
      .set('authorization', `Bearer ${driverToken}`)
      .send(dvirPayload(t.truck.id, { defect: true }));
    const wo = await prisma.workOrder.findFirstOrThrow({ where: { companyId: t.company.id } });

    const mech1 = await login(app, t.mechanic.email);
    await request(app).post(`/api/v1/repair/work-orders/${wo.id}/claim`).set('authorization', `Bearer ${mech1}`);

    const second = await prisma.user.create({
      data: {
        companyId: t.company.id,
        email: `mech2.${t.company.id.slice(0, 8)}@example.test`,
        firstName: 'Second',
        lastName: 'Mechanic',
        passwordHash: t.mechanic.passwordHash,
        status: 'ACTIVE',
        roles: { create: { roleId: (await prisma.role.findFirstOrThrow({ where: { key: 'MECHANIC' } })).id } },
      },
    });
    const mech2 = await login(app, second.email);
    const res = await request(app)
      .post(`/api/v1/repair/work-orders/${wo.id}/claim`)
      .set('authorization', `Bearer ${mech2}`);

    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('ALREADY_CLAIMED');
  });
});
