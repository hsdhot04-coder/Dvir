import { Router } from 'express';
import { ok, paginated } from '../../lib/http.js';
import { validate } from '../../middleware/validate.js';
import { authenticate, requirePermission, tenantId } from '../../middleware/auth.js';
import { writeLimiter } from '../../middleware/rateLimit.js';
import { PERMISSIONS } from '../../lib/permissions.js';
import * as service from './inspect.service.js';
import { listDvirQuerySchema, submitDvirSchema, voidDvirSchema } from './inspect.schema.js';

export const inspectRouter = Router();
inspectRouter.use(authenticate);

const actor = (req: any) => ({
  id: req.user.id,
  companyId: tenantId(req),
  ip: req.ip as string | undefined,
});

inspectRouter.get(
  '/dvir',
  requirePermission(PERMISSIONS.DVIR_VIEW),
  validate(listDvirQuerySchema, 'query'),
  async (req, res, next) => {
    try {
      const q = req.query as unknown as ReturnType<typeof listDvirQuerySchema.parse>;
      // A driver without view_all only ever sees their own inspections.
      const scoped = req.user!.permissions.has(PERMISSIONS.DVIR_VIEW_ALL) || req.user!.isSuperAdmin
        ? q.driverId
        : req.user!.id;
      const { rows, total } = await service.listDvirs(tenantId(req), { ...q, driverId: scoped });
      paginated(res, rows, { page: q.page, pageSize: q.pageSize, total });
    } catch (err) {
      next(err);
    }
  },
);

inspectRouter.get('/dvir/:id', requirePermission(PERMISSIONS.DVIR_VIEW), async (req, res, next) => {
  try {
    const dvir = await service.getDvir(tenantId(req), req.params.id);
    if (
      !req.user!.permissions.has(PERMISSIONS.DVIR_VIEW_ALL) &&
      !req.user!.isSuperAdmin &&
      dvir.driverId !== req.user!.id
    ) {
      return next(
        (await import('../../lib/errors.js')).Errors.forbidden(
          'You can only view your own inspections.',
        ),
      );
    }
    ok(res, dvir);
  } catch (err) {
    next(err);
  }
});

inspectRouter.post(
  '/dvir',
  writeLimiter,
  requirePermission(PERMISSIONS.DVIR_CREATE, PERMISSIONS.DVIR_SUBMIT),
  validate(submitDvirSchema),
  async (req, res, next) => {
    try {
      const { dvir, duplicate } = await service.submitDvir(actor(req), req.body);
      // A retried offline submission returns the original record, not a copy.
      ok(res, dvir, duplicate ? 200 : 201);
    } catch (err) {
      next(err);
    }
  },
);

inspectRouter.post(
  '/dvir/:id/void',
  requirePermission(PERMISSIONS.DVIR_VOID),
  validate(voidDvirSchema),
  async (req, res, next) => {
    try {
      ok(res, await service.voidDvir(actor(req), req.params.id, req.body.reason));
    } catch (err) {
      next(err);
    }
  },
);
