/**
 * Database seed. Creates the system roles and permissions (required in
 * every environment) and, outside production, a fictional demo company.
 *
 * Seeded accounts are for local development only and are never created
 * in production.
 */
import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { ALL_PERMISSIONS, ROLE_PERMISSIONS, ROLE_KEYS } from '../src/lib/permissions.js';

const prisma = new PrismaClient();

const ROLE_NAMES: Record<string, string> = {
  SUPER_ADMIN: 'Super Administrator',
  COMPANY_MANAGER: 'Company Manager',
  DRIVER: 'Driver',
  MECHANIC: 'Mechanic',
};

export async function seedRolesAndPermissions(client: PrismaClient = prisma) {
  for (const key of ALL_PERMISSIONS) {
    await client.permission.upsert({ where: { key }, create: { key }, update: {} });
  }

  for (const [roleKey, permissionKeys] of Object.entries(ROLE_PERMISSIONS)) {
    const role = await client.role.upsert({
      where: { key: roleKey },
      create: { key: roleKey, name: ROLE_NAMES[roleKey] ?? roleKey, isSystem: true },
      update: { name: ROLE_NAMES[roleKey] ?? roleKey },
    });

    const permissions = await client.permission.findMany({
      where: { key: { in: permissionKeys as string[] } },
    });
    await client.rolePermission.deleteMany({ where: { roleId: role.id } });
    await client.rolePermission.createMany({
      data: permissions.map((p) => ({ roleId: role.id, permissionId: p.id })),
      skipDuplicates: true,
    });
  }
}

async function seedDemoCompany() {
  if (process.env.NODE_ENV === 'production') {
    console.log('Production environment — skipping fictional demo data.');
    return;
  }

  const password = await bcrypt.hash('DevPassword123', 12);
  const company = await prisma.company.upsert({
    where: { id: '00000000-0000-4000-8000-000000000001' },
    create: {
      id: '00000000-0000-4000-8000-000000000001',
      name: 'Demo Transportation',
      legalName: 'Demo Transportation LLC',
      timezone: 'America/Chicago',
      email: 'dispatch@demo-transportation.test',
    },
    update: {},
  });

  const roles = await prisma.role.findMany();
  const roleId = (key: string) => roles.find((r) => r.key === key)!.id;

  const people = [
    { email: 'manager@demo-transportation.test', firstName: 'Sarah', lastName: 'Manager', role: ROLE_KEYS.COMPANY_MANAGER },
    { email: 'driver@demo-transportation.test', firstName: 'John', lastName: 'Driver', role: ROLE_KEYS.DRIVER },
    { email: 'mechanic@demo-transportation.test', firstName: 'Mike', lastName: 'Mechanic', role: ROLE_KEYS.MECHANIC },
  ];

  const created: Record<string, string> = {};
  for (const p of people) {
    const user = await prisma.user.upsert({
      where: { email: p.email },
      create: {
        companyId: company.id,
        email: p.email,
        firstName: p.firstName,
        lastName: p.lastName,
        passwordHash: password,
        status: 'ACTIVE',
        roles: { create: { roleId: roleId(p.role) } },
      },
      update: {},
    });
    created[p.role] = user.id;
  }

  const trucks = [
    { unitNumber: 'Unit #123', make: 'Peterbilt', model: '579', year: 2022, odometer: 125_180 },
    { unitNumber: 'Unit #456', make: 'Kenworth', model: 'T680', year: 2021, odometer: 210_455 },
    { unitNumber: 'Unit #789', make: 'Freightliner', model: 'Cascadia', year: 2023, odometer: 88_240 },
  ];

  for (const t of trucks) {
    const existing = await prisma.truck.findFirst({
      where: { companyId: company.id, unitNumber: t.unitNumber },
    });
    if (!existing) {
      const truck = await prisma.truck.create({ data: { ...t, companyId: company.id } });
      if (t.unitNumber === 'Unit #123') {
        await prisma.driverTruckAssignment.create({
          data: { companyId: company.id, truckId: truck.id, driverId: created[ROLE_KEYS.DRIVER] },
        });
      }
    }
  }

  console.log('Seeded demo company, users and trucks (development only):');
  console.log('  manager@demo-transportation.test  / DevPassword123');
  console.log('  driver@demo-transportation.test   / DevPassword123');
  console.log('  mechanic@demo-transportation.test / DevPassword123');
}

async function main() {
  await seedRolesAndPermissions();
  console.log(`Seeded ${ALL_PERMISSIONS.length} permissions and ${Object.keys(ROLE_PERMISSIONS).length} roles.`);
  await seedDemoCompany();
}

// Only run when executed directly, so tests can import the helpers.
if (process.argv[1]?.includes('seed')) {
  main()
    .catch((err) => {
      console.error(err);
      process.exit(1);
    })
    .finally(() => prisma.$disconnect());
}
