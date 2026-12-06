import { Router } from 'express';
import { ok, paginated } from '../../lib/http.js';
import { validate } from '../../middleware/validate.js';
import { authenticate, requirePermission, tenantId } from '../../middleware/auth.js';
import { writeLimiter } from '../../middleware/rateLimit.js';
import { PERMISSIONS } from '../../lib/permissions.js';
import * as service from './fleet.service.js';
import * as history from '../assets/assets.service.js';
import {
  assignDriverSchema,
  createTruckSchema,
  listQuerySchema,
  setStatusSchema,
  updateTruckSchema,
} from './fleet.schema.js';

export const fleetRouter = Router();
fleetRouter.use(authenticate);

fleetRouter.get(
  '/vehicles',
  requirePermission(PERMISSIONS.TRUCK_VIEW),
  validate(listQuerySchema, 'query'),
  async (req, res, next) => {
    try {
      const q = req.query as unknown as ReturnType<typeof listQuerySchema.parse>;
      const { rows, total } = await service.listTrucks({ companyId: tenantId(req), ...q });
      paginated(res, rows, { page: q.page, pageSize: q.pageSize, total });
    } catch (err) {
      next(err);
    }
  },
);

/** Trucks assigned to the signed-in driver — the driver home screen. */
fleetRouter.get(
  '/my-vehicles',
  requirePermission(PERMISSIONS.TRUCK_VIEW),
  async (req, res, next) => {
    try {
      ok(res, await service.trucksForDriver(tenantId(req), req.user!.id));
    } catch (err) {
      next(err);
    }
  },
);

fleetRouter.get('/vehicles/:id', requirePermission(PERMISSIONS.TRUCK_VIEW), async (req, res, next) => {
  try {
    ok(res, await service.getTruck(tenantId(req), req.params.id));
  } catch (err) {
    next(err);
  }
});

fleetRouter.post(
  '/vehicles',
  writeLimiter,
  requirePermission(PERMISSIONS.TRUCK_CREATE),
  validate(createTruckSchema),
  async (req, res, next) => {
    try {
      ok(res, await service.createTruck(tenantId(req), req.user!.id, req.body), 201);
    } catch (err) {
      next(err);
    }
  },
);

fleetRouter.patch(
  '/vehicles/:id',
  requirePermission(PERMISSIONS.TRUCK_EDIT),
  validate(updateTruckSchema),
  async (req, res, next) => {
    try {
      ok(res, await service.updateTruck(tenantId(req), req.user!.id, req.params.id, req.body));
    } catch (err) {
      next(err);
    }
  },
);

fleetRouter.post(
  '/vehicles/:id/archive',
  requirePermission(PERMISSIONS.TRUCK_ARCHIVE),
  async (req, res, next) => {
    try {
      ok(res, await service.archiveTruck(tenantId(req), req.user!.id, req.params.id));
    } catch (err) {
      next(err);
    }
  },
);

fleetRouter.post(
  '/vehicles/:id/assign-driver',
  requirePermission(PERMISSIONS.TRUCK_EDIT),
  validate(assignDriverSchema),
  async (req, res, next) => {
    try {
      ok(
        res,
        await service.assignDriver(tenantId(req), req.user!.id, req.params.id, req.body.driverId),
        201,
      );
    } catch (err) {
      next(err);
    }
  },
);

fleetRouter.post(
  '/vehicles/:id/status',
  requirePermission(PERMISSIONS.TRUCK_EDIT),
  validate(setStatusSchema),
  async (req, res, next) => {
    try {
      ok(
        res,
        await service.setTruckStatus(
          tenantId(req),
          req.user!.id,
          req.params.id,
          req.body.status,
          req.body.reason,
        ),
      );
    } catch (err) {
      next(err);
    }
  },
);

/** Fleet summary counts for the manager dashboard. */
fleetRouter.get('/summary', requirePermission(PERMISSIONS.TRUCK_VIEW), async (req, res, next) => {
  try {
    ok(res, await history.fleetSummary(tenantId(req)));
  } catch (err) {
    next(err);
  }
});
