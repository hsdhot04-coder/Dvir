import { z } from 'zod';

export const truckStatusEnum = z.enum([
  'IN_SERVICE',
  'NEEDS_REVIEW',
  'IN_REPAIR',
  'WAITING_FOR_PARTS',
  'OUT_OF_SERVICE',
  'READY_FOR_RELEASE',
]);

export const listQuerySchema = z.object({
  status: truckStatusEnum.optional(),
  search: z.string().trim().min(1).max(100).optional(),
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(100).default(25),
  includeInactive: z.coerce.boolean().default(false),
});

export const createTruckSchema = z.object({
  unitNumber: z.string().trim().min(1).max(50),
  vin: z.string().trim().length(17, 'A VIN is 17 characters.').optional(),
  make: z.string().trim().max(60).optional(),
  model: z.string().trim().max(60).optional(),
  year: z.number().int().min(1900).max(new Date().getFullYear() + 2).optional(),
  licensePlate: z.string().trim().max(20).optional(),
  odometer: z.number().int().nonnegative().optional(),
});

export const updateTruckSchema = createTruckSchema.partial();

export const assignDriverSchema = z.object({ driverId: z.string().uuid() });

export const setStatusSchema = z.object({
  status: truckStatusEnum,
  reason: z.string().trim().max(500).optional(),
});
