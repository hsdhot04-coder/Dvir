import bcrypt from 'bcryptjs';
import { PrismaClient } from '@prisma/client';
import request from 'supertest';
import type { Express } from 'express';

export const prisma = new PrismaClient();

export const TEST_PASSWORD = 'TestPassword123';

let unitCounter = 0;

/** Creates a company with a manager, driver, mechanic and one truck. */
export async function createTenant(name: string) {
  const company = await prisma.company.create({ data: { name } });
  const roles = await prisma.role.findMany();
  const roleId = (key: string) => roles.find((r) => r.key === key)!.id;
  const passwordHash = await bcrypt.hash(TEST_PASSWORD, 4);

  const mkUser = async (role: string, first: string) =>
    prisma.user.create({
      data: {
        companyId: company.id,
        email: `${first.toLowerCase()}.${company.id.slice(0, 8)}@example.test`,
        firstName: first,
        lastName: role,
        passwordHash,
        status: 'ACTIVE',
        roles: { create: { roleId: roleId(role) } },
      },
    });

  const [manager, driver, mechanic] = await Promise.all([
    mkUser('COMPANY_MANAGER', 'Manager'),
    mkUser('DRIVER', 'Driver'),
    mkUser('MECHANIC', 'Mechanic'),
  ]);

  unitCounter += 1;
  const truck = await prisma.truck.create({
    data: {
      companyId: company.id,
      unitNumber: `Unit #${100 + unitCounter}`,
      make: 'Peterbilt',
      model: '579',
      odometer: 100_000,
    },
  });

  await prisma.driverTruckAssignment.create({
    data: { companyId: company.id, truckId: truck.id, driverId: driver.id },
  });

  return { company, manager, driver, mechanic, truck };
}

export async function login(app: Express, email: string, password = TEST_PASSWORD) {
  const res = await request(app).post('/api/v1/access/login').send({ email, password });
  if (res.status !== 200) {
    throw new Error(`login failed for ${email}: ${res.status} ${JSON.stringify(res.body)}`);
  }
  return res.body.data.accessToken as string;
}

/** A complete walk-around payload; pass a defect to exercise the repair path. */
export function dvirPayload(
  truckId: string,
  opts: { defect?: boolean; odometer?: number; idempotencyKey?: string } = {},
) {
  const items = [
    { key: 'lights', label: 'Lights / Reflectors', result: 'PASS' as const },
    { key: 'brakes', label: 'Brakes', result: 'PASS' as const },
    opts.defect
      ? {
          key: 'tires',
          label: 'Tires / Wheels',
          result: 'DEFECTIVE' as const,
          notes: 'Low tread on front driver side tire.',
          priority: 'MEDIUM' as const,
        }
      : { key: 'tires', label: 'Tires / Wheels', result: 'PASS' as const },
    { key: 'coupling', label: 'Coupling Devices', result: 'PASS' as const },
    { key: 'safety', label: 'Safety Equipment', result: 'PASS' as const },
  ];
  return {
    truckId,
    odometer: opts.odometer ?? 125_430,
    overallStatus: 'SATISFACTORY' as const,
    items,
    ...(opts.idempotencyKey ? { idempotencyKey: opts.idempotencyKey } : {}),
  };
}
