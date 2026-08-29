import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { createTenant, dvirPayload, login, prisma } from './factories.js';

const app = createApp();

/**
 * Section 46: the critical authorization tests. Every case here is a
 * server-side check — hiding a button in the UI is never the control.
 */
describe('tenant isolation', () => {
  it("a driver cannot read another company's truck", async () => {
    const a = await createTenant('Company A');
    const b = await createTenant('Company B');
    const token = await login(app, a.driver.email);

    const res = await request(app)
      .get(`/api/v1/fleet/vehicles/${b.truck.id}`)
      .set('authorization', `Bearer ${token}`);

    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });

  it("a company's truck list never contains another company's trucks", async () => {
    const a = await createTenant('Company A');
    const b = await createTenant('Company B');
    const token = await login(app, a.manager.email);

    const res = await request(app)
      .get('/api/v1/fleet/vehicles')
      .set('authorization', `Bearer ${token}`);

    const ids = res.body.data.map((t: any) => t.id);
    expect(ids).toContain(a.truck.id);
    expect(ids).not.toContain(b.truck.id);
  });

  it("a driver cannot submit a DVIR against another company's truck", async () => {
    const a = await createTenant('Company A');
    const b = await createTenant('Company B');
    const token = await login(app, a.driver.email);

    const res = await request(app)
      .post('/api/v1/inspect/dvir')
      .set('authorization', `Bearer ${token}`)
      .send(dvirPayload(b.truck.id, { defect: true }));

    expect(res.status).toBe(404);
    expect(await prisma.dvir.count()).toBe(0);
  });

  it("a mechanic cannot open another company's work order", async () => {
    const a = await createTenant('Company A');
    const b = await createTenant('Company B');

    const driverB = await login(app, b.driver.email);
    await request(app)
      .post('/api/v1/inspect/dvir')
      .set('authorization', `Bearer ${driverB}`)
      .send(dvirPayload(b.truck.id, { defect: true }));
    const woB = await prisma.workOrder.findFirstOrThrow({ where: { companyId: b.company.id } });

    const mechanicA = await login(app, a.mechanic.email);
    const res = await request(app)
      .get(`/api/v1/repair/work-orders/${woB.id}`)
      .set('authorization', `Bearer ${mechanicA}`);

    expect(res.status).toBe(404);
  });

  it("a manager cannot read another company's truck history or audit log", async () => {
    const a = await createTenant('Company A');
    const b = await createTenant('Company B');
    const token = await login(app, a.manager.email);

    const history = await request(app)
      .get(`/api/v1/assets/trucks/${b.truck.id}/history`)
      .set('authorization', `Bearer ${token}`);
    expect(history.status).toBe(404);

    const audit = await request(app)
      .get('/api/v1/admin/audit-logs')
      .set('authorization', `Bearer ${token}`);
    expect(audit.status).toBe(200);
    for (const row of audit.body.data) expect(row.companyId).toBe(a.company.id);
  });

  it('a notification is only ever visible to its own recipient', async () => {
    const t = await createTenant('Notify Co');
    const driverToken = await login(app, t.driver.email);
    await request(app)
      .post('/api/v1/inspect/dvir')
      .set('authorization', `Bearer ${driverToken}`)
      .send(dvirPayload(t.truck.id, { defect: true }));

    // The defect notification went to the shop, not to the driver.
    const mechNote = await prisma.notification.findFirstOrThrow({
      where: { userId: t.mechanic.id },
    });
    const res = await request(app)
      .post(`/api/v1/notify/${mechNote.id}/read`)
      .set('authorization', `Bearer ${driverToken}`);
    expect(res.status).toBe(404);
  });
});

describe('role permissions', () => {
  it('a driver cannot create a truck', async () => {
    const t = await createTenant('Perm Co');
    const token = await login(app, t.driver.email);
    const res = await request(app)
      .post('/api/v1/fleet/vehicles')
      .set('authorization', `Bearer ${token}`)
      .send({ unitNumber: 'Unit #999' });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });

  it('a mechanic cannot approve their own repair (manager-only action)', async () => {
    const t = await createTenant('Approval Co');
    const driverToken = await login(app, t.driver.email);
    const mechanicToken = await login(app, t.mechanic.email);

    await request(app)
      .post('/api/v1/inspect/dvir')
      .set('authorization', `Bearer ${driverToken}`)
      .send(dvirPayload(t.truck.id, { defect: true }));
    const wo = await prisma.workOrder.findFirstOrThrow({ where: { companyId: t.company.id } });

    await request(app)
      .post(`/api/v1/repair/work-orders/${wo.id}/claim`)
      .set('authorization', `Bearer ${mechanicToken}`);
    await request(app)
      .post(`/api/v1/repair/work-orders/${wo.id}/complete`)
      .set('authorization', `Bearer ${mechanicToken}`)
      .send({ repairNotes: 'Done.', laborHours: 1, parts: [], fileIds: [] });

    const res = await request(app)
      .post(`/api/v1/repair/work-orders/${wo.id}/approve`)
      .set('authorization', `Bearer ${mechanicToken}`)
      .send({ releaseTruck: true });

    expect(res.status).toBe(403);
    // The truck stayed out of service.
    expect((await prisma.truck.findUniqueOrThrow({ where: { id: t.truck.id } })).status).toBe(
      'READY_FOR_RELEASE',
    );
  });

  it('a driver cannot change repair status or complete a work order', async () => {
    const t = await createTenant('Driver Limits Co');
    const driverToken = await login(app, t.driver.email);
    await request(app)
      .post('/api/v1/inspect/dvir')
      .set('authorization', `Bearer ${driverToken}`)
      .send(dvirPayload(t.truck.id, { defect: true }));
    const wo = await prisma.workOrder.findFirstOrThrow({ where: { companyId: t.company.id } });

    const claim = await request(app)
      .post(`/api/v1/repair/work-orders/${wo.id}/claim`)
      .set('authorization', `Bearer ${driverToken}`);
    expect(claim.status).toBe(403);

    const complete = await request(app)
      .post(`/api/v1/repair/work-orders/${wo.id}/complete`)
      .set('authorization', `Bearer ${driverToken}`)
      .send({ repairNotes: 'I fixed it myself.', laborHours: 1, parts: [], fileIds: [] });
    expect(complete.status).toBe(403);
  });

  it('a driver sees only their own DVIRs, while the shop sees all of them', async () => {
    const t = await createTenant('Scope Co');
    const otherDriver = await prisma.user.create({
      data: {
        companyId: t.company.id,
        email: `other.${t.company.id.slice(0, 8)}@example.test`,
        firstName: 'Other',
        lastName: 'Driver',
        passwordHash: t.driver.passwordHash,
        status: 'ACTIVE',
        roles: { create: { roleId: (await prisma.role.findFirstOrThrow({ where: { key: 'DRIVER' } })).id } },
      },
    });

    const driverToken = await login(app, t.driver.email);
    await request(app)
      .post('/api/v1/inspect/dvir')
      .set('authorization', `Bearer ${driverToken}`)
      .send(dvirPayload(t.truck.id));

    const otherToken = await login(app, otherDriver.email);
    const otherList = await request(app)
      .get('/api/v1/inspect/dvir')
      .set('authorization', `Bearer ${otherToken}`);
    expect(otherList.body.data).toHaveLength(0);

    const mechanicToken = await login(app, t.mechanic.email);
    const shopList = await request(app)
      .get('/api/v1/inspect/dvir')
      .set('authorization', `Bearer ${mechanicToken}`);
    expect(shopList.body.data).toHaveLength(1);
  });

  it("a driver cannot open another driver's DVIR directly", async () => {
    const t = await createTenant('Cross Driver Co');
    const driverToken = await login(app, t.driver.email);
    const submitted = await request(app)
      .post('/api/v1/inspect/dvir')
      .set('authorization', `Bearer ${driverToken}`)
      .send(dvirPayload(t.truck.id));

    const other = await prisma.user.create({
      data: {
        companyId: t.company.id,
        email: `snoop.${t.company.id.slice(0, 8)}@example.test`,
        firstName: 'Snoop',
        lastName: 'Driver',
        passwordHash: t.driver.passwordHash,
        status: 'ACTIVE',
        roles: { create: { roleId: (await prisma.role.findFirstOrThrow({ where: { key: 'DRIVER' } })).id } },
      },
    });
    const otherToken = await login(app, other.email);

    const res = await request(app)
      .get(`/api/v1/inspect/dvir/${submitted.body.data.id}`)
      .set('authorization', `Bearer ${otherToken}`);
    expect(res.status).toBe(403);
  });

  it('an unauthenticated request is rejected', async () => {
    const res = await request(app).get('/api/v1/fleet/vehicles');
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
  });
});
