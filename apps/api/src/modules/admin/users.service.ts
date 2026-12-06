import { prisma } from '../../lib/prisma.js';
import { Errors } from '../../lib/errors.js';
import { hashPassword } from '../../lib/password.js';
import { AuditAction, recordAudit } from '../audit/audit.service.js';

export interface Actor {
  id: string;
  companyId: string;
  ip?: string | null;
}

export async function listUsers(
  companyId: string,
  f: { role?: string; search?: string; page: number; pageSize: number },
) {
  const where = {
    companyId,
    ...(f.role ? { roles: { some: { role: { key: f.role } } } } : {}),
    ...(f.search
      ? {
          OR: [
            { firstName: { contains: f.search, mode: 'insensitive' as const } },
            { lastName: { contains: f.search, mode: 'insensitive' as const } },
            { email: { contains: f.search, mode: 'insensitive' as const } },
          ],
        }
      : {}),
  };

  const [rows, total] = await Promise.all([
    prisma.user.findMany({
      where,
      select: {
        id: true, email: true, firstName: true, lastName: true, phone: true,
        status: true, lastLoginAt: true, createdAt: true,
        roles: { select: { role: { select: { key: true, name: true } } } },
      },
      orderBy: { createdAt: 'desc' },
      skip: (f.page - 1) * f.pageSize,
      take: f.pageSize,
    }),
    prisma.user.count({ where }),
  ]);
  return { rows, total };
}

export async function createUser(
  actor: Actor,
  data: {
    email: string;
    firstName: string;
    lastName: string;
    password: string;
    roleKey: string;
    phone?: string;
  },
) {
  const existing = await prisma.user.findUnique({ where: { email: data.email } });
  if (existing) {
    throw Errors.conflict('EMAIL_IN_USE', 'An account with that email already exists.');
  }
  const role = await prisma.role.findUnique({ where: { key: data.roleKey } });
  if (!role) throw Errors.notFound('Role');
  if (role.key === 'SUPER_ADMIN') {
    throw Errors.forbidden('Super administrators cannot be created from a company account.');
  }

  const user = await prisma.$transaction(async (tx) => {
    const created = await tx.user.create({
      data: {
        companyId: actor.companyId,
        email: data.email,
        firstName: data.firstName,
        lastName: data.lastName,
        phone: data.phone ?? null,
        passwordHash: await hashPassword(data.password),
        status: 'ACTIVE',
        roles: { create: { roleId: role.id } },
      },
      select: { id: true, email: true, firstName: true, lastName: true, status: true },
    });
    await recordAudit(
      {
        companyId: actor.companyId,
        actorId: actor.id,
        action: AuditAction.USER_CREATED,
        objectType: 'User',
        objectId: created.id,
        ip: actor.ip,
        metadata: { role: role.key },
      },
      tx,
    );
    return created;
  });
  return user;
}

/** Deactivation preserves the user's history and revokes their sessions. */
export async function deactivateUser(actor: Actor, userId: string) {
  const user = await prisma.user.findFirst({ where: { id: userId, companyId: actor.companyId } });
  if (!user) throw Errors.notFound('User');
  if (userId === actor.id) {
    throw Errors.conflict('CANNOT_DEACTIVATE_SELF', 'You cannot deactivate your own account.');
  }

  return prisma.$transaction(async (tx) => {
    const updated = await tx.user.update({
      where: { id: userId },
      data: { status: 'DEACTIVATED' },
      select: { id: true, status: true },
    });
    await tx.session.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    await recordAudit(
      {
        companyId: actor.companyId,
        actorId: actor.id,
        action: AuditAction.USER_DEACTIVATED,
        objectType: 'User',
        objectId: userId,
        ip: actor.ip,
      },
      tx,
    );
    return updated;
  });
}
