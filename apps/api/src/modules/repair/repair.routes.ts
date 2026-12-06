import { Router } from 'express';
import { ok, paginated } from '../../lib/http.js';
import { validate } from '../../middleware/validate.js';
import { authenticate, requirePermission, tenantId } from '../../middleware/auth.js';
import { writeLimiter } from '../../middleware/rateLimit.js';
import { PERMISSIONS } from '../../lib/permissions.js';
import * as service from './repair.service.js';
import {
  approveSchema,
  completeWorkOrderSchema,
  createWorkOrderSchema,
  listWorkOrderQuerySchema,
  returnSchema,
  updateWorkOrderSchema,
} from './repair.schema.js';

export const repairRouter = Router();
repairRouter.use(authenticate);

const actor = (req: any) => ({
  id: req.user.id,
  companyId: tenantId(req),
  ip: req.ip as string | undefined,
});

repairRouter.get(
  '/work-orders',
  requirePermission(PERMISSIONS.WORKORDER_VIEW),
  validate(listWorkOrderQuerySchema, 'query'),
  async (req, res, next) => {
    try {
      const q = req.query as unknown as ReturnType<typeof listWorkOrderQuerySchema.parse>;
      const { rows, total } = await service.listWorkOrders(tenantId(req), req.user!.id, q);
      paginated(res, rows, { page: q.page, pageSize: q.pageSize, total });
    } catch (err) {
      next(err);
    }
  },
);

repairRouter.get(
  '/work-orders/:id',
  requirePermission(PERMISSIONS.WORKORDER_VIEW),
  async (req, res, next) => {
    try {
      ok(res, await service.getWorkOrder(tenantId(req), req.params.id));
    } catch (err) {
      next(err);
    }
  },
);

repairRouter.post(
  '/work-orders',
  writeLimiter,
  requirePermission(PERMISSIONS.WORKORDER_CREATE),
  validate(createWorkOrderSchema),
  async (req, res, next) => {
    try {
      ok(res, await service.createWorkOrder(actor(req), req.body), 201);
    } catch (err) {
      next(err);
    }
  },
);

/** A mechanic claiming the job for themselves. */
repairRouter.post(
  '/work-orders/:id/claim',
  requirePermission(PERMISSIONS.WORKORDER_CLAIM),
  async (req, res, next) => {
    try {
      ok(res, await service.claimWorkOrder(actor(req), req.params.id, req.user!.id));
    } catch (err) {
      next(err);
    }
  },
);

/** A manager assigning the job to a named mechanic. */
repairRouter.post(
  '/work-orders/:id/assign',
  requirePermission(PERMISSIONS.WORKORDER_ASSIGN),
  async (req, res, next) => {
    try {
      const mechanicId = String(req.body?.mechanicId ?? '');
      if (!mechanicId) {
        return next(
          (await import('../../lib/errors.js')).Errors.validation([
            { field: 'mechanicId', message: 'A mechanic is required.' },
          ]),
        );
      }
      ok(res, await service.claimWorkOrder(actor(req), req.params.id, mechanicId));
    } catch (err) {
      next(err);
    }
  },
);

repairRouter.patch(
  '/work-orders/:id',
  requirePermission(PERMISSIONS.WORKORDER_EDIT),
  validate(updateWorkOrderSchema),
  async (req, res, next) => {
    try {
      ok(res, await service.updateWorkOrder(actor(req), req.params.id, req.body));
    } catch (err) {
      next(err);
    }
  },
);

repairRouter.post(
  '/work-orders/:id/complete',
  requirePermission(PERMISSIONS.WORKORDER_COMPLETE),
  validate(completeWorkOrderSchema),
  async (req, res, next) => {
    try {
      ok(res, await service.completeWorkOrder(actor(req), req.params.id, req.body));
    } catch (err) {
      next(err);
    }
  },
);

repairRouter.post(
  '/work-orders/:id/approve',
  requirePermission(PERMISSIONS.WORKORDER_APPROVE),
  validate(approveSchema),
  async (req, res, next) => {
    try {
      ok(res, await service.approveWorkOrder(actor(req), req.params.id, req.body));
    } catch (err) {
      next(err);
    }
  },
);

repairRouter.post(
  '/work-orders/:id/return',
  requirePermission(PERMISSIONS.WORKORDER_APPROVE),
  validate(returnSchema),
  async (req, res, next) => {
    try {
      ok(res, await service.returnWorkOrder(actor(req), req.params.id, req.body.reason));
    } catch (err) {
      next(err);
    }
  },
);
