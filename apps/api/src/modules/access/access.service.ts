import { prisma } from '../../lib/prisma.js';
import { Errors } from '../../lib/errors.js';
import { hashPassword, verifyPassword } from '../../lib/password.js';
import {
  generateRefreshToken,
  generateUrlToken,
  hashToken,
  refreshExpiry,
  signAccessToken,
} from '../../lib/tokens.js';
import { AuditAction, recordAudit } from '../audit/audit.service.js';

const MAX_FAILED_ATTEMPTS = 5;
const LOCK_MINUTES = 15;

export interface SessionContext {
  ip?: string | null;
  userAgent?: string | null;
}

export interface AuthResult {
  accessToken: string;
  refreshToken: string;
  user: {
    id: string;
    email: string;
    firstName: string;
    lastName: string;
    companyId: string | null;
    isSuperAdmin: boolean;
    roles: string[];
    permissions: string[];
  };
}

async function buildAuthResult(userId: string, ctx: SessionContext): Promise<AuthResult> {
  const user = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    include: {
      roles: { include: { role: { include: { permissions: { include: { permission: true } } } } } },
    },
  });

  const permissions = new Set<string>();
  for (const ur of user.roles) for (const rp of ur.role.permissions) permissions.add(rp.permission.key);

  const { token: refreshToken, hash } = generateRefreshToken();
  await prisma.session.create({
    data: {
      userId: user.id,
      refreshTokenHash: hash,
      expiresAt: refreshExpiry(),
      ip: ctx.ip ?? null,
      userAgent: ctx.userAgent ?? null,
    },
  });

  return {
    accessToken: signAccessToken({
      sub: user.id,
      companyId: user.companyId,
      isSuperAdmin: user.isSuperAdmin,
    }),
    refreshToken,
    user: {
      id: user.id,
      email: user.email,
      firstName: user.firstName,
      lastName: user.lastName,
      companyId: user.companyId,
      isSuperAdmin: user.isSuperAdmin,
      roles: user.roles.map((r) => r.role.key),
      permissions: [...permissions],
    },
  };
}

export async function login(
  email: string,
  password: string,
  ctx: SessionContext,
): Promise<AuthResult> {
  const user = await prisma.user.findUnique({ where: { email } });

  // Always run a hash comparison so a missing account and a wrong password
  // take a comparable amount of time.
  if (!user) {
    await verifyPassword(password, '$2a$12$invalidinvalidinvalidinvalidinvalidinvalidinvalidinv');
    await recordAudit({ action: AuditAction.USER_LOGIN_FAILED, ip: ctx.ip, metadata: { email } });
    throw Errors.invalidCredentials();
  }

  if (user.lockedUntil && user.lockedUntil > new Date()) {
    throw Errors.accountLocked(user.lockedUntil);
  }

  const valid = await verifyPassword(password, user.passwordHash);

  if (!valid) {
    const failed = user.failedLoginCount + 1;
    const lock = failed >= MAX_FAILED_ATTEMPTS;
    await prisma.user.update({
      where: { id: user.id },
      data: {
        failedLoginCount: lock ? 0 : failed,
        lockedUntil: lock ? new Date(Date.now() + LOCK_MINUTES * 60_000) : user.lockedUntil,
      },
    });
    await recordAudit({
      companyId: user.companyId,
      actorId: user.id,
      action: AuditAction.USER_LOGIN_FAILED,
      ip: ctx.ip,
      metadata: { attempt: failed, locked: lock },
    });
    throw Errors.invalidCredentials();
  }

  if (user.status !== 'ACTIVE') throw Errors.accountInactive();

  await prisma.user.update({
    where: { id: user.id },
    data: { failedLoginCount: 0, lockedUntil: null, lastLoginAt: new Date() },
  });
  await recordAudit({
    companyId: user.companyId,
    actorId: user.id,
    action: AuditAction.USER_LOGIN,
    ip: ctx.ip,
  });

  return buildAuthResult(user.id, ctx);
}

/** Rotates the refresh token: the presented token is revoked as it is used. */
export async function refresh(token: string, ctx: SessionContext): Promise<AuthResult> {
  const session = await prisma.session.findUnique({
    where: { refreshTokenHash: hashToken(token) },
    include: { user: true },
  });

  if (!session || session.revokedAt || session.expiresAt < new Date()) {
    throw Errors.unauthorized('Your session has expired. Please log in again.');
  }
  if (session.user.status !== 'ACTIVE') throw Errors.accountInactive();

  await prisma.session.update({
    where: { id: session.id },
    data: { revokedAt: new Date() },
  });

  return buildAuthResult(session.userId, ctx);
}

export async function logout(token: string, actorId?: string, ip?: string | null) {
  const session = await prisma.session.findUnique({ where: { refreshTokenHash: hashToken(token) } });
  if (session && !session.revokedAt) {
    await prisma.session.update({ where: { id: session.id }, data: { revokedAt: new Date() } });
  }
  if (actorId) {
    await recordAudit({ actorId, action: AuditAction.USER_LOGOUT, ip });
  }
}

/** Revokes every active session for a user (used on password change/reset). */
export async function revokeAllSessions(userId: string) {
  await prisma.session.updateMany({
    where: { userId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

/**
 * Starts a password reset. Always resolves the same way so the endpoint
 * cannot be used to discover which email addresses exist.
 */
export async function requestPasswordReset(email: string, ip?: string | null): Promise<string | null> {
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user || user.status === 'DEACTIVATED') return null;

  const token = generateUrlToken();
  await prisma.user.update({
    where: { id: user.id },
    data: { passwordResetToken: hashToken(token), passwordResetSentAt: new Date() },
  });
  await recordAudit({
    companyId: user.companyId,
    actorId: user.id,
    action: AuditAction.PASSWORD_RESET_REQUESTED,
    ip,
  });
  // Returned so the caller can hand it to the email channel; never logged.
  return token;
}

const RESET_TOKEN_TTL_MINUTES = 60;

export async function resetPassword(token: string, newPassword: string, ip?: string | null) {
  const user = await prisma.user.findUnique({ where: { passwordResetToken: hashToken(token) } });
  if (!user || !user.passwordResetSentAt) {
    throw new (await import('../../lib/errors.js')).AppError(
      400,
      'INVALID_RESET_TOKEN',
      'This password reset link is invalid or has already been used.',
    );
  }
  const age = Date.now() - user.passwordResetSentAt.getTime();
  if (age > RESET_TOKEN_TTL_MINUTES * 60_000) {
    throw new (await import('../../lib/errors.js')).AppError(
      400,
      'RESET_TOKEN_EXPIRED',
      'This password reset link has expired. Request a new one.',
    );
  }

  await prisma.user.update({
    where: { id: user.id },
    data: {
      passwordHash: await hashPassword(newPassword),
      passwordResetToken: null,
      passwordResetSentAt: null,
      failedLoginCount: 0,
      lockedUntil: null,
    },
  });
  await revokeAllSessions(user.id);
  await recordAudit({
    companyId: user.companyId,
    actorId: user.id,
    action: AuditAction.PASSWORD_RESET_COMPLETED,
    ip,
  });
}

export async function changePassword(userId: string, current: string, next: string) {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  if (!(await verifyPassword(current, user.passwordHash))) {
    throw Errors.invalidCredentials();
  }
  await prisma.user.update({
    where: { id: userId },
    data: { passwordHash: await hashPassword(next) },
  });
  await revokeAllSessions(userId);
}
