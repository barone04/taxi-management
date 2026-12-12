import { prisma } from '../../database/prisma';
import { audit } from '../../services/audit.service';
import type { AuthUser } from '../../types/auth';
import { AppError } from '../../utils/errors';
import { pageMeta } from '../../utils/pagination';
import { hashPassword } from '../auth/auth.service';
import { usersRepository, userSelect } from './users.repository';
import type { CreateUserInput, ListUsersQuery, UpdateUserInput } from './users.schema';

async function linkDriver(tx: Parameters<Parameters<typeof prisma.$transaction>[0]>[0], userId: string, driverId: string | null) {
  await tx.driver.updateMany({ where: { userId }, data: { userId: null } });
  if (driverId) {
    const driver = await tx.driver.findUnique({ where: { id: driverId } });
    if (!driver) throw AppError.notFound('Tài xế');
    if (driver.userId && driver.userId !== userId) throw AppError.conflict('Tài xế đã được liên kết với tài khoản khác');
    await tx.driver.update({ where: { id: driverId }, data: { userId } });
  }
}

export const usersService = {
  async list(q: ListUsersQuery) {
    const { items, total } = await usersRepository.list(q);
    return { items, meta: pageMeta(q.page, q.pageSize, total) };
  },

  async get(id: string) {
    const u = await usersRepository.findById(id);
    if (!u) throw AppError.notFound('Người dùng');
    return u;
  },

  roles: () => usersRepository.listRoles(),

  async create(input: CreateUserInput, actor: AuthUser, ip?: string) {
    if (input.driverId && input.role !== 'DRIVER') throw AppError.badRequest('Chỉ tài khoản vai trò DRIVER mới liên kết tài xế');
    const passwordHash = await hashPassword(input.password);
    return prisma.$transaction(async (tx) => {
      const role = await usersRepository.roleByName(input.role, tx);
      const user = await tx.user.create({
        data: {
          username: input.username,
          email: input.email.toLowerCase(),
          fullName: input.fullName,
          passwordHash,
          roleId: role.id,
          isActive: input.isActive,
        },
      });
      if (input.driverId) await linkDriver(tx, user.id, input.driverId);
      const out = await usersRepository.findById(user.id, tx);
      await audit({ userId: actor.id, action: 'CREATE', entityType: 'user', entityId: user.id, newValue: out, ip }, tx);
      return out;
    });
  },

  async update(id: string, input: UpdateUserInput, actor: AuthUser, ip?: string) {
    if (id === actor.id && (input.isActive === false || (input.role && input.role !== actor.role))) {
      throw AppError.badRequest('Không thể tự khóa hoặc đổi vai trò của chính mình');
    }
    const passwordHash = input.password ? await hashPassword(input.password) : undefined;
    return prisma.$transaction(async (tx) => {
      const before = await tx.user.findUnique({ where: { id }, select: userSelect });
      if (!before) throw AppError.notFound('Người dùng');
      const role = input.role ? await usersRepository.roleByName(input.role, tx) : undefined;
      const finalRole = input.role ?? before.role.name;
      if (input.driverId && finalRole !== 'DRIVER') throw AppError.badRequest('Chỉ tài khoản vai trò DRIVER mới liên kết tài xế');
      await tx.user.update({
        where: { id },
        data: {
          email: input.email?.toLowerCase(),
          fullName: input.fullName,
          isActive: input.isActive,
          roleId: role?.id,
          passwordHash,
        },
      });
      if (input.driverId !== undefined) await linkDriver(tx, id, input.driverId);
      else if (input.role && input.role !== 'DRIVER') await linkDriver(tx, id, null);
      if (input.isActive === false || passwordHash) {
        await tx.refreshToken.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: new Date() } });
      }
      const after = await usersRepository.findById(id, tx);
      await audit(
        {
          userId: actor.id,
          action: passwordHash ? 'UPDATE_WITH_PASSWORD_RESET' : 'UPDATE',
          entityType: 'user',
          entityId: id,
          oldValue: before,
          newValue: after,
          ip,
        },
        tx,
      );
      return after;
    });
  },

  /** Users are never hard-deleted (audit trail); they are deactivated. */
  async deactivate(id: string, actor: AuthUser, ip?: string) {
    if (id === actor.id) throw AppError.badRequest('Không thể khóa tài khoản của chính mình');
    return prisma.$transaction(async (tx) => {
      const before = await tx.user.findUnique({ where: { id }, select: userSelect });
      if (!before) throw AppError.notFound('Người dùng');
      await tx.user.update({ where: { id }, data: { isActive: false } });
      await tx.refreshToken.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: new Date() } });
      await audit({ userId: actor.id, action: 'DEACTIVATE', entityType: 'user', entityId: id, oldValue: before, ip }, tx);
      return { id, isActive: false };
    });
  },
};
