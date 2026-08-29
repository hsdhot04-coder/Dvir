import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import { ok, paginated } from '../../lib/http.js';
import { validate } from '../../middleware/validate.js';
import { authenticate, requirePermission, tenantId } from '../../middleware/auth.js';
import { PERMISSIONS } from '../../lib/permissions.js';
import { passwordSchema } from '../../lib/password.js';
import * as users from './users.service.js';

export const adminRouter = Router();
adminRouter.use(authenticate);

const listUsersSchema = z.object({
  role: z.string().optional(),
  search: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(100).default(25),
});

const createUserSchema = z.object({
  email: z.string().email().toLowerCase().trim(),
  firstName: z.string().trim().min(1).max(60),
  lastName: z.string().trim().min(1).max(60),
  password: passwordSchema,
  roleKey: z.enum(['DRIVER', 'MECHANIC', 'COMPANY_MANAGER']),
  phone: z.string().trim().max(30).optional(),
});

const actor = (req: any) => ({
  id: req.user.id,
  companyId: tenantId(req),
  ip: req.ip as string | undefined,
});

adminRouter.get(
  '/users',
  requirePermission(PERMISSIONS.USER_VIEW),
  validate(listUsersSchema, 'query'),
  async (req, res, next) => {
    try {
      const q = req.query as unknown as ReturnType<typeof listUsersSchema.parse>;
      const { rows, total } = await users.listUsers(tenantId(req), q);
      paginated(res, rows, { page: q.page, pageSize: q.pageSize, total });
    } catch (err) {
      next(err);
    }
  },
);

adminRouter.post(
  '/users',
  requirePermission(PERMISSIONS.USER_CREATE),
  validate(createUserSchema),
  async (req, res, next) => {
    try {
      ok(res, await users.createUser(actor(req), req.body), 201);
    } catch (err) {
      next(err);
    }
  },
);

adminRouter.post(
  '/users/:id/deactivate',
  requirePermission(PERMISSIONS.USER_DEACTIVATE),
  async (req, res, next) => {
    try {
      ok(res, await users.deactivateUser(actor(req), req.params.id));
    } catch (err) {
      next(err);
    }
  },
);

const auditQuerySchema = z.object({
  action: z.string().optional(),
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(100).default(50),
});

adminRouter.get(
  '/audit-logs',
  requirePermission(PERMISSIONS.AUDIT_VIEW),
  validate(auditQuerySchema, 'query'),
  async (req, res, next) => {
    try {
      const q = req.query as unknown as ReturnType<typeof auditQuerySchema.parse>;
      const where = { companyId: tenantId(req), ...(q.action ? { action: q.action } : {}) };
      const [rows, total] = await Promise.all([
        prisma.auditLog.findMany({
          where,
          orderBy: { createdAt: 'desc' },
          skip: (q.page - 1) * q.pageSize,
          take: q.pageSize,
          include: { actor: { select: { id: true, firstName: true, lastName: true, email: true } } },
        }),
        prisma.auditLog.count({ where }),
      ]);
      paginated(res, rows, { page: q.page, pageSize: q.pageSize, total });
    } catch (err) {
      next(err);
    }
  },
);
