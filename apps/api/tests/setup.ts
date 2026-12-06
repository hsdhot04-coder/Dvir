import { beforeAll, afterAll, beforeEach } from 'vitest';

// The suite must never touch the development database.
process.env.NODE_ENV = 'test';
process.env.DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? 'postgresql://postgres@localhost:5433/dvir_test';
process.env.JWT_ACCESS_SECRET = 'test-access-secret-value-at-least-32-chars';
process.env.JWT_REFRESH_SECRET = 'test-refresh-secret-value-at-least-32-chars';
process.env.DVIR_CORRECTION_WINDOW_MINUTES = '5';

const { PrismaClient } = await import('@prisma/client');
const prisma = new PrismaClient();

const { seedRolesAndPermissions } = await import('../prisma/seed.js');

/** Wipes tenant data between tests; roles and permissions are re-seeded once. */
export async function resetDatabase() {
  await prisma.$executeRawUnsafe(`
    TRUNCATE TABLE
      audit_logs, notifications, work_order_parts, work_orders, defects,
      dvir_items, dvirs, truck_events, driver_truck_assignments, trucks,
      sessions, user_roles, users, company_settings, feature_flags,
      counters, files, companies
    RESTART IDENTITY CASCADE;
  `);
}

beforeAll(async () => {
  await resetDatabase();
  await seedRolesAndPermissions(prisma as never);
});

beforeEach(async () => {
  await resetDatabase();
});

afterAll(async () => {
  await prisma.$disconnect();
});

export { prisma };
