import { z } from 'zod';

export const workOrderStatusEnum = z.enum([
  'OPEN', 'ASSIGNED', 'IN_PROGRESS', 'WAITING_FOR_PARTS',
  'WAITING_FOR_APPROVAL', 'COMPLETED', 'CLOSED', 'CANCELLED',
]);

export const listWorkOrderQuerySchema = z.object({
  status: workOrderStatusEnum.optional(),
  truckId: z.string().uuid().optional(),
  mechanicId: z.string().uuid().optional(),
  priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']).optional(),
  mine: z.coerce.boolean().default(false),
  search: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(100).default(25),
});

export const partSchema = z.object({
  name: z.string().trim().min(1).max(120),
  partNumber: z.string().trim().max(60).optional(),
  quantity: z.number().int().positive().max(999).default(1),
  unitCost: z.number().nonnegative().max(1_000_000).optional(),
});

export const updateWorkOrderSchema = z.object({
  repairNotes: z.string().trim().max(4000).optional(),
  laborHours: z.number().nonnegative().max(999).optional(),
  status: z.enum(['IN_PROGRESS', 'WAITING_FOR_PARTS']).optional(),
  parts: z.array(partSchema).max(50).optional(),
});

export const completeWorkOrderSchema = z.object({
  repairNotes: z.string().trim().min(3, 'Describe the work performed.').max(4000),
  laborHours: z.number().nonnegative().max(999),
  parts: z.array(partSchema).max(50).default([]),
  fileIds: z.array(z.string().uuid()).max(10).default([]),
});

export const approveSchema = z.object({
  releaseTruck: z.boolean().default(true),
  notes: z.string().trim().max(2000).optional(),
});

export const returnSchema = z.object({
  reason: z.string().trim().min(3, 'Explain what still needs work.').max(2000),
});

export const createWorkOrderSchema = z.object({
  truckId: z.string().uuid(),
  description: z.string().trim().min(3).max(4000),
  priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']).default('MEDIUM'),
  assignedMechanicId: z.string().uuid().optional(),
});
