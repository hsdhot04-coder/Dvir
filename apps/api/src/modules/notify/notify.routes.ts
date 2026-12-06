import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import { ok } from '../../lib/http.js';
import { validate } from '../../middleware/validate.js';
import { authenticate, tenantId } from '../../middleware/auth.js';
import { Errors } from '../../lib/errors.js';

export const notifyRouter = Router();
notifyRouter.use(authenticate);

const listSchema = z.object({
  unreadOnly: z.coerce.boolean().default(false),
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(100).default(25),
});

/** A user only ever sees their own notifications. */
notifyRouter.get('/', validate(listSchema, 'query'), async (req, res, next) => {
  try {
    const q = req.query as unknown as ReturnType<typeof listSchema.parse>;
    const where = {
      userId: req.user!.id,
      companyId: tenantId(req),
      ...(q.unreadOnly ? { readAt: null } : {}),
    };
    const [rows, total, unread] = await Promise.all([
      prisma.notification.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
      }),
      prisma.notification.count({ where }),
      prisma.notification.count({ where: { userId: req.user!.id, readAt: null } }),
    ]);
    res.json({
      success: true,
      data: rows,
      meta: {
        page: q.page,
        pageSize: q.pageSize,
        total,
        totalPages: Math.max(1, Math.ceil(total / q.pageSize)),
        unread,
      },
    });
  } catch (err) {
    next(err);
  }
});

notifyRouter.post('/:id/read', async (req, res, next) => {
  try {
    const found = await prisma.notification.findFirst({
      where: { id: req.params.id, userId: req.user!.id },
    });
    if (!found) throw Errors.notFound('Notification');
    ok(
      res,
      await prisma.notification.update({
        where: { id: req.params.id },
        data: { readAt: found.readAt ?? new Date() },
      }),
    );
  } catch (err) {
    next(err);
  }
});

notifyRouter.post('/read-all', async (req, res, next) => {
  try {
    const result = await prisma.notification.updateMany({
      where: { userId: req.user!.id, readAt: null },
      data: { readAt: new Date() },
    });
    ok(res, { marked: result.count });
  } catch (err) {
    next(err);
  }
});
