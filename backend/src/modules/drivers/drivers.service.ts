import { prisma } from '../../database/prisma';
import { assignDriverToVehicle } from '../../services/assignment.service';
import { audit } from '../../services/audit.service';
import type { AuthUser } from '../../types/auth';
import { AppError } from '../../utils/errors';
import { pageMeta } from '../../utils/pagination';
import { hashPassword } from '../auth/auth.service';
import { driversRepository, toDriverDto } from './drivers.repository';
import type { CreateDriverInput, ListDriversQuery, UpdateDriverInput } from './drivers.schema';

export const driversService = {
  async list(q: ListDriversQuery) {
    const { items, total } = await driversRepository.list(q);
    return { items: items.map(toDriverDto), meta: pageMeta(q.page, q.pageSize, total) };
  },

  async get(id: string, user: AuthUser) {
    if (user.role === 'DRIVER' && user.driverId !== id) throw AppError.forbidden();
    const d = await driversRepository.findById(id);
    if (!d) throw AppError.notFound('Tài xế');
    const stats = await driversRepository.stats(id);
    const byStatus = Object.fromEntries(stats.map((s) => [s.status, s._count]));
    const completed = stats.find((s) => s.status === 'COMPLETED');
    return {
      ...toDriverDto(d),
      stats: {
        tripsByStatus: byStatus,
        totalTrips: stats.reduce((a, s) => a + s._count, 0),
        totalDistanceMeters: completed?._sum.distanceMeters ?? 0,
        totalRevenue: Number(completed?._sum.fareAmount ?? 0),
      },
    };
  },

  async create(input: CreateDriverInput, actor: AuthUser, ip?: string) {
    const passwordHash = input.account ? await hashPassword(input.account.password) : null;
    return prisma.$transaction(async (tx) => {
      let userId: string | null = null;
      if (input.account) {
        const role = await tx.role.findUniqueOrThrow({ where: { name: 'DRIVER' } });
        const user = await tx.user.create({
          data: {
            username: input.account.username,
            email: (input.email ?? `${input.account.username}@driver.local`).toLowerCase(),
            fullName: input.fullName,
            passwordHash: passwordHash!,
            roleId: role.id,
          },
        });
        userId = user.id;
      }
      const d = await tx.driver.create({
        data: {
          userId,
          driverCode: input.driverCode,
          fullName: input.fullName,
          phone: input.phone,
          email: input.email,
          licenseNumber: input.licenseNumber,
          licenseExpiryDate: new Date(input.licenseExpiryDate),
          status: input.status,
        },
      });
      if (input.vehicleId) {
        await assignDriverToVehicle(tx, { vehicleId: input.vehicleId, driverId: d.id, actorId: actor.id, note: 'Phân công khi tạo tài xế' });
      }
      const out = toDriverDto((await driversRepository.findById(d.id, tx))!);
      await audit({ userId: actor.id, action: 'CREATE', entityType: 'driver', entityId: d.id, newValue: out, ip }, tx);
      return out;
    });
  },

  async update(id: string, input: UpdateDriverInput, actor: AuthUser, ip?: string) {
    return prisma.$transaction(async (tx) => {
      const before = await driversRepository.findById(id, tx);
      if (!before) throw AppError.notFound('Tài xế');
      if (input.status && input.status !== 'ACTIVE') {
        const active = await tx.trip.findFirst({ where: { driverId: id, status: { in: ['ASSIGNED', 'IN_PROGRESS'] } } });
        if (active) throw AppError.invalidState(`Tài xế đang có chuyến ${active.tripCode} chưa hoàn thành`);
      }
      await tx.driver.update({
        where: { id },
        data: { ...input, licenseExpiryDate: input.licenseExpiryDate ? new Date(input.licenseExpiryDate) : undefined },
      });
      const after = toDriverDto((await driversRepository.findById(id, tx))!);
      await audit({ userId: actor.id, action: 'UPDATE', entityType: 'driver', entityId: id, oldValue: toDriverDto(before), newValue: after, ip }, tx);
      return after;
    });
  },

  /** Drivers are never hard-deleted (trip history); they become INACTIVE and lose their vehicle. */
  async deactivate(id: string, actor: AuthUser, ip?: string) {
    return prisma.$transaction(async (tx) => {
      const before = await driversRepository.findById(id, tx);
      if (!before) throw AppError.notFound('Tài xế');
      const active = await tx.trip.findFirst({ where: { driverId: id, status: { in: ['ASSIGNED', 'IN_PROGRESS'] } } });
      if (active) throw AppError.invalidState(`Tài xế đang có chuyến ${active.tripCode} chưa hoàn thành`);
      await tx.vehicleAssignment.updateMany({ where: { driverId: id, unassignedAt: null }, data: { unassignedAt: new Date() } });
      await tx.driver.update({ where: { id }, data: { status: 'INACTIVE' } });
      if (before.userId) {
        await tx.user.update({ where: { id: before.userId }, data: { isActive: false } });
        await tx.refreshToken.updateMany({ where: { userId: before.userId, revokedAt: null }, data: { revokedAt: new Date() } });
      }
      await audit({ userId: actor.id, action: 'DEACTIVATE', entityType: 'driver', entityId: id, oldValue: toDriverDto(before), ip }, tx);
      return { id, status: 'INACTIVE' };
    });
  },

  async assignVehicle(id: string, vehicleId: string | null, note: string | undefined, actor: AuthUser, ip?: string) {
    return prisma.$transaction(async (tx) => {
      const driver = await tx.driver.findUnique({ where: { id } });
      if (!driver) throw AppError.notFound('Tài xế');
      const current = await tx.vehicleAssignment.findFirst({ where: { driverId: id, unassignedAt: null } });
      let result = null;
      if (vehicleId) {
        result = await assignDriverToVehicle(tx, { vehicleId, driverId: id, actorId: actor.id, note });
      } else if (current) {
        result = await assignDriverToVehicle(tx, { vehicleId: current.vehicleId, driverId: null, actorId: actor.id, note });
      }
      await audit(
        {
          userId: actor.id,
          action: vehicleId ? 'ASSIGN_VEHICLE' : 'UNASSIGN_VEHICLE',
          entityType: 'driver',
          entityId: id,
          oldValue: current ? { vehicleId: current.vehicleId } : null,
          newValue: { vehicleId },
          ip,
        },
        tx,
      );
      return result;
    });
  },

  async assignments(id: string, user: AuthUser) {
    if (user.role === 'DRIVER' && user.driverId !== id) throw AppError.forbidden();
    return driversRepository.assignments(id);
  },
};
