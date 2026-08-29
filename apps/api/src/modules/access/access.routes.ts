import { Router } from 'express';
import { ok } from '../../lib/http.js';
import { validate } from '../../middleware/validate.js';
import { authenticate } from '../../middleware/auth.js';
import { authLimiter } from '../../middleware/rateLimit.js';
import { env } from '../../config/env.js';
import * as service from './access.service.js';
import {
  changePasswordSchema,
  forgotPasswordSchema,
  loginSchema,
  refreshSchema,
  resetPasswordSchema,
} from './access.schema.js';

export const accessRouter = Router();

const ctx = (req: any) => ({ ip: req.ip, userAgent: req.header('user-agent') });

accessRouter.post('/login', authLimiter, validate(loginSchema), async (req, res, next) => {
  try {
    const result = await service.login(req.body.email, req.body.password, ctx(req));
    ok(res, result);
  } catch (err) {
    next(err);
  }
});

accessRouter.post('/refresh', validate(refreshSchema), async (req, res, next) => {
  try {
    ok(res, await service.refresh(req.body.refreshToken, ctx(req)));
  } catch (err) {
    next(err);
  }
});

accessRouter.post('/logout', validate(refreshSchema), async (req, res, next) => {
  try {
    await service.logout(req.body.refreshToken, undefined, req.ip);
    ok(res, { loggedOut: true });
  } catch (err) {
    next(err);
  }
});

accessRouter.post(
  '/forgot-password',
  authLimiter,
  validate(forgotPasswordSchema),
  async (req, res, next) => {
    try {
      const token = await service.requestPasswordReset(req.body.email, req.ip);
      // The same response is returned whether or not the account exists.
      const payload: Record<string, unknown> = {
        message: 'If that email is registered, a reset link has been sent.',
      };
      // Outside production there is no mail channel yet, so the token is
      // returned to make the flow testable end to end.
      if (env.NODE_ENV !== 'production' && token) payload.resetToken = token;
      ok(res, payload);
    } catch (err) {
      next(err);
    }
  },
);

accessRouter.post(
  '/reset-password',
  authLimiter,
  validate(resetPasswordSchema),
  async (req, res, next) => {
    try {
      await service.resetPassword(req.body.token, req.body.password, req.ip);
      ok(res, { message: 'Your password has been updated. Please log in.' });
    } catch (err) {
      next(err);
    }
  },
);

accessRouter.post(
  '/change-password',
  authenticate,
  validate(changePasswordSchema),
  async (req, res, next) => {
    try {
      await service.changePassword(req.user!.id, req.body.currentPassword, req.body.newPassword);
      ok(res, { message: 'Your password has been updated.' });
    } catch (err) {
      next(err);
    }
  },
);

accessRouter.get('/me', authenticate, async (req, res) => {
  const u = req.user!;
  ok(res, {
    id: u.id,
    email: u.email,
    firstName: u.firstName,
    lastName: u.lastName,
    companyId: u.companyId,
    isSuperAdmin: u.isSuperAdmin,
    roles: u.roles,
    permissions: [...u.permissions],
  });
});
