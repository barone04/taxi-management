import { prisma, type Tx } from '../../database/prisma';
import { assignDriverToVehicle } from '../../services/assignment.service';
import { audit } from '../../services/audit.service';
import { emitVehicle, SocketEvents } from '../../services/realtime.service';
import type { AuthUser } from '../../types/auth';
import { AppError } from '../../utils/errors';
import { pageMeta } from '../../utils/pagination';
import { tripsRepository } from '../trips/trips.repository';
import { toVehicleDto, vehiclesRepository } from './vehicles.repository';
import type { CreateVehicleInput, ListVehiclesQuery, UpdateVehicleInput } from './vehicles.schema';

async function attachDevice(tx: Tx, vehicleId: string, deviceId: string | null) {
  if (deviceId) {
    const device = await tx.gpsDevice.findUnique({ where: { id: deviceId } });
    if (!device) throw AppError.notFound('Thiết bị GPS');
    if (device.vehicleId && device.vehicleId !== vehicleId) throw AppError.conflict('Thiết bị GPS đã được gắn cho phương tiện khác');
  }
  await tx.gpsDevice.updateMany({ where: { vehicleId, NOT: deviceId ? { id: deviceId } : undefined }, data: { vehicleId: null } });
  if (deviceId) await tx.gpsDevice.update({ where: { id: deviceId }, data: { vehicleId } });
}

export const vehiclesService = {
  async list(q: ListVehiclesQuery) {
    const { items, total } = await vehiclesRepository.list(q);
    return { items: items.map(toVehicleDto), meta: pageMeta(q.page, q.pageSize, total) };
  },

  async get(id: string) {
    const v = await vehiclesRepository.findById(id);
    if (!v) throw AppError.notFound('Phương tiện');
    const [activeTrip, tripStats] = await Promise.all([
      vehiclesRepository.activeTrip(id),
      prisma.trip.aggregate({
        where: { vehicleId: id, status: 'COMPLETED' },
        _count: true,
        _sum: { distanceMeters: true },
      }),
    ]);
    return {
      ...toVehicleDto(v),
      activeTrip,
      stats: { completedTrips: tripStats._count, totalDistanceMeters: tripStats._sum.distanceMeters ?? 0 },
    };
  },

  async create(input: CreateVehicleInput, actor: AuthUser, ip?: string) {
    return prisma.$transaction(async (tx) => {
      const { gpsDeviceId, driverId, ...data } = input;
      const v = await tx.vehicle.create({ data });
      if (gpsDeviceId) await attachDevice(tx, v.id, gpsDeviceId);
      if (driverId) await assignDriverToVehicle(tx, { vehicleId: v.id, driverId, actorId: actor.id, note: 'Phân công khi tạo xe' });
      const out = toVehicleDto((await vehiclesRepository.findById(v.id, tx))!);
      await audit({ userId: actor.id, action: 'CREATE', entityType: 'vehicle', entityId: v.id, newValue: out, ip }, tx);
      return out;
    });
  },

  async update(id: string, input: UpdateVehicleInput, actor: AuthUser, ip?: string) {
    const result = await prisma.$transaction(async (tx) => {
      const before = await vehiclesRepository.findById(id, tx);
      if (!before) throw AppError.notFound('Phương tiện');
      if (before.deactivatedAt) throw AppError.invalidState('Phương tiện đã ngừng sử dụng');
      const { gpsDeviceId, ...data } = input;
      if (data.status && data.status !== before.status) {
        const active = await vehiclesRepository.activeTrip(id, tx);
        if (active) {
          throw AppError.invalidState(`Không thể đổi trạng thái khi xe có chuyến ${active.tripCode} chưa hoàn thành`);
        }
      }
      await tx.vehicle.update({ where: { id }, data });
      if (gpsDeviceId !== undefined) await attachDevice(tx, id, gpsDeviceId);
      const after = toVehicleDto((await vehiclesRepository.findById(id, tx))!);
      await audit({ userId: actor.id, action: 'UPDATE', entityType: 'vehicle', entityId: id, oldValue: toVehicleDto(before), newValue: after, ip }, tx);
      return { before, after };
    });
    if (result.before.status !== result.after.status) {
      emitVehicle(id, SocketEvents.VEHICLE_STATUS, { vehicleId: id, status: result.after.status });
    }
    return result.after;
  },

  /** "Ngừng sử dụng": soft delete, keeps all journeys for history. */
  async deactivate(id: string, actor: AuthUser, ip?: string) {
    const out = await prisma.$transaction(async (tx) => {
      const before = await vehiclesRepository.findById(id, tx);
      if (!before) throw AppError.notFound('Phương tiện');
      if (before.deactivatedAt) throw AppError.invalidState('Phương tiện đã ngừng sử dụng trước đó');
      const active = await vehiclesRepository.activeTrip(id, tx);
      if (active) throw AppError.invalidState(`Xe đang có chuyến ${active.tripCode} chưa hoàn thành`);
      await tx.vehicleAssignment.updateMany({ where: { vehicleId: id, unassignedAt: null }, data: { unassignedAt: new Date() } });
      const v = await tx.vehicle.update({ where: { id }, data: { status: 'OFFLINE', deactivatedAt: new Date() } });
      await audit({ userId: actor.id, action: 'DEACTIVATE', entityType: 'vehicle', entityId: id, oldValue: toVehicleDto(before), ip }, tx);
      return v;
    });
    emitVehicle(id, SocketEvents.VEHICLE_STATUS, { vehicleId: id, status: 'OFFLINE', deactivated: true });
    return out;
  },

  async assignDriver(id: string, driverId: string | null, note: string | undefined, actor: AuthUser, ip?: string) {
    return prisma.$transaction(async (tx) => {
      const before = await tx.vehicleAssignment.findFirst({ where: { vehicleId: id, unassignedAt: null } });
      const assignment = await assignDriverToVehicle(tx, { vehicleId: id, driverId, actorId: actor.id, note });
      await audit(
        {
          userId: actor.id,
          action: driverId ? 'ASSIGN_DRIVER' : 'UNASSIGN_DRIVER',
          entityType: 'vehicle',
          entityId: id,
          oldValue: before ? { driverId: before.driverId } : null,
          newValue: { driverId },
          ip,
        },
        tx,
      );
      return assignment;
    });
  },

  assignments: (id: string) => vehiclesRepository.assignments(id),

  async currentPosition(id: string, user: AuthUser) {
    await this.assertCanView(id, user);
    const pos = await vehiclesRepository.currentPosition(id);
    if (!pos) throw new AppError(404, 'NOT_FOUND', 'Phương tiện chưa có dữ liệu GPS');
    return pos;
  },

  async journeys(id: string, from: Date, to: Date, status: string | undefined, user: AuthUser) {
    await this.assertCanView(id, user);
    if (to <= from) throw AppError.badRequest('Thời gian kết thúc phải sau thời gian bắt đầu');
    const rows = await tripsRepository.search({
      page: 1,
      pageSize: 500,
      sortBy: 'startedAt',
      sortOrder: 'asc',
      vehicleId: id,
      from,
      to,
      status: status as never,
      driverId: user.role === 'DRIVER' ? (user.driverId ?? '00000000-0000-0000-0000-000000000000') : undefined,
    });
    return rows;
  },

  /** Drivers may only see the vehicle they are currently assigned to. */
  async assertCanView(vehicleId: string, user: AuthUser) {
    const exists = await prisma.vehicle.findUnique({ where: { id: vehicleId }, select: { id: true } });
    if (!exists) throw AppError.notFound('Phương tiện');
    if (user.role !== 'DRIVER') return;
    const a = user.driverId
      ? await prisma.vehicleAssignment.findFirst({ where: { vehicleId, driverId: user.driverId, unassignedAt: null } })
      : null;
    if (!a) throw AppError.forbidden('Bạn chỉ được xem phương tiện đang được phân công');
  },
};
