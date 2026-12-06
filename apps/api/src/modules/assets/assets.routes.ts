import { Router } from 'express';
import { ok } from '../../lib/http.js';
import { authenticate, requirePermission, tenantId } from '../../middleware/auth.js';
import { PERMISSIONS } from '../../lib/permissions.js';
import * as service from './assets.service.js';

export const assetsRouter = Router();
assetsRouter.use(authenticate);

assetsRouter.get(
  '/trucks/:id/history',
  requirePermission(PERMISSIONS.TRUCK_VIEW),
  async (req, res, next) => {
    try {
      ok(res, await service.truckHistory(tenantId(req), req.params.id));
    } catch (err) {
      next(err);
    }
  },
);
