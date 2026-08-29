import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { createTenant, dvirPayload, login, prisma } from './factories.js';

const app = createApp();

/**
 * Section 51: the first production workflow, end to end.
 * Manager creates the fleet, driver reports a defect, mechanic repairs it,
 * manager approves and releases, driver is notified, history records it all.
 */
describe('V1 end-to-end workflow', () => {
  it('runs driver → DVIR → defect → work order → mechanic → manager → release → notification → history', async () => {
    const t = await createTenant('Acme Freight');
    const driverToken = await login(app, t.driver.email);
    const mechanicToken = await login(app, t.mechanic.email);
    const managerToken = await login(app, t.manager.email);

    // 6. Driver sees the truck assigned to them.
    const mine = await request(app)
      .get('/api/v1/fleet/my-vehicles')
      .set('authorization', `Bearer ${driverToken}`);
    expect(mine.status).toBe(200);
    expect(mine.body.data).toHaveLength(1);
    expect(mine.body.data[0].id).toBe(t.truck.id);

    // 7-12. Driver submits a DVIR reporting a tire defect.
    const submit = await request(app)
      .post('/api/v1/inspect/dvir')
      .set('authorization', `Bearer ${driverToken}`)
      .send(dvirPayload(t.truck.id, { defect: true }));
    expect(submit.status).toBe(201);
    expect(submit.body.data.status).toBe('DEFECT_REPORTED');
    expect(submit.body.data.dvirNumber).toMatch(/^DVIR-\d{4}-\d{7}$/);
    const dvirId = submit.body.data.id;

    // 13-14. The backend created the defect and a work order.
    const defects = await prisma.defect.findMany({ where: { dvirId } });
    expect(defects).toHaveLength(1);
    expect(defects[0].description).toContain('Low tread');

    const workOrders = await prisma.workOrder.findMany({ where: { dvirId } });
    expect(workOrders).toHaveLength(1);
    expect(workOrders[0].workOrderNumber).toMatch(/^WO-\d{4}-\d{7}$/);
    const workOrderId = workOrders[0].id;

    // The truck is grounded for review, not still in service.
    const grounded = await prisma.truck.findUniqueOrThrow({ where: { id: t.truck.id } });
    expect(grounded.status).toBe('NEEDS_REVIEW');

    // 15. The shop was notified.
    const mechNotifications = await request(app)
      .get('/api/v1/notify')
      .set('authorization', `Bearer ${mechanicToken}`);
    expect(mechNotifications.body.data.some((n: any) => n.type === 'DEFECT_REPORTED')).toBe(true);

    // 17-20. Mechanic sees and claims the job.
    const list = await request(app)
      .get('/api/v1/repair/work-orders')
      .set('authorization', `Bearer ${mechanicToken}`);
    expect(list.body.data.map((w: any) => w.id)).toContain(workOrderId);

    const claim = await request(app)
      .post(`/api/v1/repair/work-orders/${workOrderId}/claim`)
      .set('authorization', `Bearer ${mechanicToken}`);
    expect(claim.status).toBe(200);
    expect(claim.body.data.status).toBe('IN_PROGRESS');
    expect((await prisma.truck.findUniqueOrThrow({ where: { id: t.truck.id } })).status).toBe('IN_REPAIR');

    // 21-25. Mechanic records the repair and completes it.
    const complete = await request(app)
      .post(`/api/v1/repair/work-orders/${workOrderId}/complete`)
      .set('authorization', `Bearer ${mechanicToken}`)
      .send({
        repairNotes: 'Replaced front driver side tire. Checked all others — OK.',
        laborHours: 1.5,
        parts: [{ name: '295/75R22.5 Tire', quantity: 1, unitCost: 412.5 }],
        fileIds: [],
      });
    expect(complete.status).toBe(200);

    // Completing a repair must NOT put the truck back in service on its own.
    expect(complete.body.data.status).toBe('WAITING_FOR_APPROVAL');
    const awaiting = await prisma.truck.findUniqueOrThrow({ where: { id: t.truck.id } });
    expect(awaiting.status).toBe('READY_FOR_RELEASE');

    // 26. The manager was notified that a repair needs review.
    const mgrNotifications = await request(app)
      .get('/api/v1/notify')
      .set('authorization', `Bearer ${managerToken}`);
    expect(mgrNotifications.body.data.some((n: any) => n.type === 'MANAGER_APPROVAL')).toBe(true);

    // 27-28. Manager reviews and releases the truck.
    const approve = await request(app)
      .post(`/api/v1/repair/work-orders/${workOrderId}/approve`)
      .set('authorization', `Bearer ${managerToken}`)
      .send({ releaseTruck: true });
    expect(approve.status).toBe(200);
    expect(approve.body.data.status).toBe('CLOSED');

    const released = await prisma.truck.findUniqueOrThrow({ where: { id: t.truck.id } });
    expect(released.status).toBe('IN_SERVICE');
    expect(released.statusReason).toBeNull();

    // 29-30. The driver is told their repair is done.
    const driverNotifications = await request(app)
      .get('/api/v1/notify')
      .set('authorization', `Bearer ${driverToken}`);
    const release = driverNotifications.body.data.find((n: any) => n.type === 'TRUCK_RELEASED');
    expect(release).toBeTruthy();
    expect(release.body).toContain('has been repaired');
    expect(driverNotifications.body.meta.unread).toBeGreaterThan(0);

    // 31. Truck history records the whole lifecycle.
    const history = await request(app)
      .get(`/api/v1/assets/trucks/${t.truck.id}/history`)
      .set('authorization', `Bearer ${managerToken}`);
    expect(history.status).toBe(200);
    const types = history.body.data.events.map((e: any) => e.type);
    expect(types).toEqual(
      expect.arrayContaining([
        'DVIR_SUBMITTED',
        'WORK_ORDER_CREATED',
        'WORK_ORDER_ASSIGNED',
        'REPAIR_COMPLETED',
        'TRUCK_RELEASED',
      ]),
    );
    expect(history.body.data.stats.openWorkOrders).toBe(0);
    expect(history.body.data.stats.currentOdometer).toBe(125_430);

    // The audit trail recorded each significant action.
    const actions = (await prisma.auditLog.findMany({ where: { companyId: t.company.id } })).map(
      (a) => a.action,
    );
    expect(actions).toEqual(
      expect.arrayContaining([
        'USER_LOGIN',
        'DVIR_SUBMITTED',
        'DEFECT_CREATED',
        'WORK_ORDER_ASSIGNED',
        'WORK_ORDER_COMPLETED',
        'WORK_ORDER_APPROVED',
        'TRUCK_RELEASED',
      ]),
    );
  });

  it('leaves a clean inspection in service and opens no work order', async () => {
    const t = await createTenant('Clean Runs');
    const token = await login(app, t.driver.email);

    const res = await request(app)
      .post('/api/v1/inspect/dvir')
      .set('authorization', `Bearer ${token}`)
      .send(dvirPayload(t.truck.id, { defect: false }));

    expect(res.status).toBe(201);
    expect(res.body.data.status).toBe('SUBMITTED');
    expect(await prisma.workOrder.count({ where: { companyId: t.company.id } })).toBe(0);
    expect((await prisma.truck.findUniqueOrThrow({ where: { id: t.truck.id } })).status).toBe(
      'IN_SERVICE',
    );
  });

  it('returns a repair to the shop instead of releasing when the manager rejects it', async () => {
    const t = await createTenant('Returns Co');
    const driverToken = await login(app, t.driver.email);
    const mechanicToken = await login(app, t.mechanic.email);
    const managerToken = await login(app, t.manager.email);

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
      .send({ repairNotes: 'Swapped tire.', laborHours: 1, parts: [], fileIds: [] });

    const returned = await request(app)
      .post(`/api/v1/repair/work-orders/${wo.id}/return`)
      .set('authorization', `Bearer ${managerToken}`)
      .send({ reason: 'Torque spec not recorded. Please re-check and document.' });

    expect(returned.status).toBe(200);
    expect(returned.body.data.status).toBe('IN_PROGRESS');
    expect((await prisma.truck.findUniqueOrThrow({ where: { id: t.truck.id } })).status).toBe(
      'IN_REPAIR',
    );
  });
});
