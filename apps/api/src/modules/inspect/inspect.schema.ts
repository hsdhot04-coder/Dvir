import { z } from 'zod';

export const inspectionResultEnum = z.enum(['PASS', 'DEFECTIVE', 'NA']);
export const priorityEnum = z.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']);
export const overallEnum = z.enum(['SATISFACTORY', 'UNSATISFACTORY', 'OUT_OF_SERVICE']);

/**
 * A single walk-around item. A DEFECTIVE result must carry a description,
 * enforced here so an unusable defect can never reach the shop.
 */
export const dvirItemSchema = z
  .object({
    key: z.string().trim().min(1).max(60),
    label: z.string().trim().min(1).max(120),
    result: inspectionResultEnum,
    notes: z.string().trim().max(2000).optional(),
    priority: priorityEnum.optional(),
    fileIds: z.array(z.string().uuid()).max(10).optional(),
  })
  .refine((v) => v.result !== 'DEFECTIVE' || (v.notes && v.notes.length > 0), {
    message: 'Describe the defect before submitting.',
    path: ['notes'],
  });

export const submitDvirSchema = z.object({
  truckId: z.string().uuid(),
  odometer: z.number().int().nonnegative().max(9_999_999),
  overallStatus: overallEnum.default('SATISFACTORY'),
  notes: z.string().trim().max(2000).optional(),
  items: z.array(dvirItemSchema).min(1, 'An inspection must include at least one item.'),
  /** Makes offline retries safe: the same key returns the original DVIR. */
  idempotencyKey: z.string().trim().min(8).max(100).optional(),
  saveAsDraft: z.boolean().default(false),
});

export const listDvirQuerySchema = z.object({
  status: z
    .enum([
      'DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'DEFECT_REPORTED',
      'IN_REPAIR', 'COMPLETED', 'RELEASED', 'VOIDED',
    ])
    .optional(),
  truckId: z.string().uuid().optional(),
  driverId: z.string().uuid().optional(),
  search: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(100).default(25),
});

export const voidDvirSchema = z.object({
  reason: z.string().trim().min(3).max(500),
});
