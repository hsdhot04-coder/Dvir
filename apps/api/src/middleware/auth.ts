import type { NextFunction, Request, Response } from 'express';
import { prisma } from '../lib/prisma.js';
import { Errors } from '../lib/errors.js';
import { verifyAccessToken } from '../lib/tokens.js';
import type { PermissionKey } from '../lib/permissions.js';

export interface AuthUser {
  id: string;
  companyId: string | null;
  isSuperAdmin: boolean;
  email: string;
  firstName: string;
  lastName: string;
  roles: string[];
  permissions: Set<string>;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

/**
 * Verifies the bearer token and loads the user's live roles and
 * permissions from the database on every request, so a revoked role or a
 * deactivated account takes effect immediately rather than when the token
 * happens to expire.
 */
export async function authenticate(req: Request, _res: Response, next: NextFunction) {
  try {
    const header = req.header('authorization');
    if (!header?.startsWith('Bearer ')) throw Errors.unauthorized();

    let payload;
    try {
      payload = verifyAccessToken(header.slice(7));
    } catch {
      throw Errors.unauthorized('Your session has expired. Please log in again.');
    }

    const user = await prisma.user.findUnique({
      where: { id: payload.sub },
      include: { roles: { include: { role: { include: { permissions: { include: { permission: true } } } } } } },
    });

    if (!user) throw Errors.unauthorized();
    if (user.status !== 'ACTIVE') throw Errors.accountInactive();

    const permissions = new Set<string>();
    for (const ur of user.roles) {
      for (const rp of ur.role.permissions) permissions.add(rp.permission.key);
    }

    req.user = {
      id: user.id,
      companyId: user.companyId,
      isSuperAdmin: user.isSuperAdmin,
      email: user.email,
      firstName: user.firstName,
      lastName: user.lastName,
      roles: user.roles.map((r) => r.role.key),
      permissions,
    };
    next();
  } catch (err) {
    next(err);
  }
}

/** Requires every listed permission. Super admins bypass the check. */
export function requirePermission(...required: PermissionKey[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    const user = req.user;
    if (!user) return next(Errors.unauthorized());
    if (user.isSuperAdmin) return next();
    const missing = required.filter((p) => !user.permissions.has(p));
    if (missing.length > 0) return next(Errors.forbidden());
    next();
  };
}

/**
 * Resolves the tenant for the request. Every tenant-scoped query must use
 * this value — never a company id supplied by the client.
 */
export function tenantId(req: Request): string {
  const user = req.user;
  if (!user) throw Errors.unauthorized();
  if (!user.companyId) {
    // Super admins act on a company by naming it explicitly in the path.
    const explicit = req.params.companyId ?? req.header('x-company-id');
    if (user.isSuperAdmin && explicit) return explicit;
    throw Errors.forbidden('This account is not attached to a company.');
  }
  return user.companyId;
}

export function requireRole(...roles: string[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    const user = req.user;
    if (!user) return next(Errors.unauthorized());
    if (user.isSuperAdmin) return next();
    if (!user.roles.some((r) => roles.includes(r))) return next(Errors.forbidden());
    next();
  };
}
