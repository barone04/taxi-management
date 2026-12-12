import { prisma, type Tx } from '../../database/prisma';
import { audit } from '../../services/audit.service';
import { processJourney } from '../../services/journey-processing.service';
import { emitToOps, emitToUser, emitVehicle, SocketEvents } from '../../services/realtime.service';
import { computeFare, getSettings, journeyConfigFrom } from '../../services/settings.service';
import type { AuthUser } from '../../types/auth';
import { AppError } from '../../utils/errors';
import { pageMeta } from '../../utils/pagination';
import { gpsRepository } from '../gps/gps.repository';
import { tripsRepository, type TripDto } from './trips.repository';
import type { CreateTripInput, ListTripsQuery, TripStatusName, UpdateTripInput } from './trips.schema';

/** Allowed state transitions (the state machine). */
export const TRANSITIONS: Record<TripStatusName, TripStatusName[]> = {
  PENDING: ['ASSIGNED', 'CANCELLED'],
  ASSIGNED: ['ASSIGNED', 'IN_PROGRESS', 'CANCELLED'],
  IN_PROGRESS: ['COMPLETED', 'CANCELLED'],
  COMPLETED: [],
  CANCELLED: [],
};

const STATUS_VI: Record<TripStatusName, string> = {
  PENDING: 'Chờ phân công',
  ASSIGNED: 'Đã phân công',
  IN_PROGRESS: 'Đang thực hiện',
  COMPLETED: 'Hoàn thành',
  CANCELLED: 'Đã hủy',
};

function assertTransition(from: string, to: TripStatusName) {
  if (!TRANSITIONS[from as TripStatusName]?.includes(to)) {
    throw AppError.invalidState(
      `Không thể chuyển chuyến xe từ "${STATUS_VI[from as TripStatusName] ?? from}" sang "${STATUS_VI[to]}"`,
      { from, to },
    );
  }
}

/** Drivers can only act on / see their own trips. */
function assertTripAccess(trip: TripDto, user: AuthUser) {
  if (user.role !== 'DRIVER') return;
  if (!user.driverId || trip.driver?.id !== user.driverId) {
    throw AppError.forbidden('Bạn chỉ được thao tác với chuyến xe được phân công cho mình');
  }
}

async function loadTrip(id: string, db: Tx | typeof prisma = prisma) {
  const t = await tripsRepository.findById(id, db);
  if (!t) throw AppError.notFound('Chuyến xe');
  return t;
}

/** Validate vehicle + driver can take a trip (inside the transaction). */
async function resolveAssignment(tx: Tx, tripId: string, vehicleId?: string, driverId?: string) {
  if (!vehicleId && driverId) {
    const a = await tx.vehicleAssignment.findFirst({ where: { driverId, unassignedAt: null } });
    if (!a) throw AppError.badRequest('Tài xế chưa được phân công phương tiện, vui lòng chọn phương tiện');
    vehicleId = a.vehicleId;
  }
  if (vehicleId && !driverId) {
    const a = await tx.vehicleAssignment.findFirst({ where: { vehicleId, unassignedAt: null } });
    if (!a) throw AppError.badRequest('Phương tiện chưa có tài xế, vui lòng chọn tài xế');
    driverId = a.driverId;
  }
  const [vehicle, driver] = await Promise.all([
    tx.vehicle.findUnique({ where: { id: vehicleId! } }),
    tx.driver.findUnique({ where: { id: driverId! } }),
  ]);
  if (!vehicle) throw AppError.notFound('Phương tiện');
  if (!driver) throw AppError.notFound('Tài xế');
  if (vehicle.deactivatedAt) throw AppError.invalidState('Phương tiện đã ngừng sử dụng');
  if (vehicle.status === 'MAINTENANCE') throw AppError.invalidState('Không thể phân công phương tiện đang bảo trì');
  if (vehicle.status === 'OFFLINE') throw AppError.invalidState('Không thể phân công phương tiện đang ngừng hoạt động');
  if (driver.status !== 'ACTIVE') throw AppError.invalidState('Tài xế không ở trạng thái hoạt động');
  if (driver.licenseExpiryDate.getTime() < Date.now()) throw AppError.invalidState('Giấy phép lái xe của tài xế đã hết hạn');

  const busy = await tx.trip.findFirst({
    where: {
      id: { not: tripId },
      status: { in: ['ASSIGNED', 'IN_PROGRESS'] },
      OR: [{ vehicleId: vehicle.id }, { driverId: driver.id }],
    },
    select: { tripCode: true, vehicleId: true },
  });
  if (busy) {
    throw AppError.conflict(
      busy.vehicleId === vehicle.id
        ? `Phương tiện đang có chuyến ${busy.tripCode} chưa hoàn thành`
        : `Tài xế đang có chuyến ${busy.tripCode} chưa hoàn thành`,
    );
  }
  return { vehicle, driver };
}

async function notify(trip: TripDto) {
  emitToOps(SocketEvents.TRIP_UPDATED, trip);
  if (trip.vehicle) emitVehicle(trip.vehicle.id, SocketEvents.TRIP_UPDATED, trip);
  if (trip.driver) {
    const d = await prisma.driver.findUnique({ where: { id: trip.driver.id }, select: { userId: true } });
    if (d?.userId) emitToUser(d.userId, SocketEvents.TRIP_UPDATED, trip);
  }
}

export const tripsService = {
  async list(q: ListTripsQuery, user: AuthUser) {
    if (user.role === 'DRIVER') q = { ...q, driverId: user.driverId ?? '00000000-0000-0000-0000-000000000000' };
    const { items, total } = await tripsRepository.search(q);
    return { items, meta: pageMeta(q.page, q.pageSize, total) };
  },

  async get(id: string, user: AuthUser) {
    const trip = await loadTrip(id);
    assertTripAccess(trip, user);
    return trip;
  },

  async create(input: CreateTripInput, actor: AuthUser, ip?: string) {
    const trip = await prisma.$transaction(async (tx) => {
      const tripCode = await tripsRepository.nextTripCode(tx);
      const created = await tx.trip.create({
        data: {
          tripCode,
          customerName: input.customerName,
          customerPhone: input.customerPhone,
          pickupAddress: input.pickupAddress,
          dropoffAddress: input.dropoffAddress,
          requestedAt: input.requestedAt ?? new Date(),
          notes: input.notes,
          createdBy: actor.id,
        },
      });
      await tripsRepository.setLocations(tx, created.id, input.pickupLocation, input.dropoffLocation);
      const createdAt = new Date();
      await tripsRepository.addHistory(tx, { tripId: created.id, previousStatus: null, newStatus: 'PENDING', changedBy: actor.id, changedAt: createdAt });

      if (input.vehicleId || input.driverId) {
        const { vehicle, driver } = await resolveAssignment(tx, created.id, input.vehicleId, input.driverId);
        await tx.trip.update({
          where: { id: created.id },
          data: { vehicleId: vehicle.id, driverId: driver.id, status: 'ASSIGNED', assignedAt: new Date() },
        });
        // +1 ms keeps PENDING -> ASSIGNED strictly ordered in the history
        await tripsRepository.addHistory(tx, {
          tripId: created.id,
          previousStatus: 'PENDING',
          newStatus: 'ASSIGNED',
          changedBy: actor.id,
          changedAt: new Date(createdAt.getTime() + 1),
        });
      }
      const out = (await tripsRepository.findById(created.id, tx))!;
      await audit({ userId: actor.id, action: 'CREATE', entityType: 'trip', entityId: created.id, newValue: out, ip }, tx);
      return out;
    });
    await notify(trip);
    return trip;
  },

  async update(id: string, input: UpdateTripInput, actor: AuthUser, ip?: string) {
    const trip = await prisma.$transaction(async (tx) => {
      const locked = await tripsRepository.lock(tx, id);
      if (!locked) throw AppError.notFound('Chuyến xe');
      const before = (await tripsRepository.findById(id, tx))!;
      const editable = ['PENDING', 'ASSIGNED'].includes(locked.status);
      const { pickupLocation, dropoffLocation, fareAmount, notes, ...fields } = input;
      if (Object.keys(fields).length || pickupLocation !== undefined || dropoffLocation !== undefined) {
        if (!editable) throw AppError.invalidState('Chỉ được sửa thông tin chuyến khi chưa bắt đầu');
      }
      if (fareAmount !== undefined) {
        if (locked.status !== 'COMPLETED') throw AppError.invalidState('Chỉ điều chỉnh cước khi chuyến đã hoàn thành');
        if (actor.role !== 'ADMIN') throw AppError.forbidden('Chỉ quản trị viên được điều chỉnh cước');
      }
      await tx.trip.update({ where: { id }, data: { ...fields, notes, fareAmount } });
      await tripsRepository.setLocations(tx, id, pickupLocation, dropoffLocation);
      const after = (await tripsRepository.findById(id, tx))!;
      await audit({ userId: actor.id, action: 'UPDATE', entityType: 'trip', entityId: id, oldValue: before, newValue: after, ip }, tx);
      return after;
    });
    await notify(trip);
    return trip;
  },

  async assign(id: string, vehicleId: string | undefined, driverId: string | undefined, actor: AuthUser, ip?: string) {
    const trip = await prisma.$transaction(async (tx) => {
      const locked = await tripsRepository.lock(tx, id);
      if (!locked) throw AppError.notFound('Chuyến xe');
      assertTransition(locked.status, 'ASSIGNED');
      const before = (await tripsRepository.findById(id, tx))!;
      const { vehicle, driver } = await resolveAssignment(tx, id, vehicleId, driverId);
      await tx.trip.update({
        where: { id },
        data: { vehicleId: vehicle.id, driverId: driver.id, status: 'ASSIGNED', assignedAt: new Date() },
      });
      const reason =
        locked.status === 'ASSIGNED' ? `Phân công lại: ${before.vehicle?.licensePlate ?? '-'} / ${before.driver?.fullName ?? '-'}` : null;
      await tripsRepository.addHistory(tx, { tripId: id, previousStatus: locked.status, newStatus: 'ASSIGNED', changedBy: actor.id, reason });
      const after = (await tripsRepository.findById(id, tx))!;
      await audit({ userId: actor.id, action: 'ASSIGN', entityType: 'trip', entityId: id, oldValue: before, newValue: after, ip }, tx);
      return after;
    });
    await notify(trip);
    return trip;
  },

  async start(id: string, startedAt: Date | undefined, actor: AuthUser, ip?: string) {
    const trip = await prisma.$transaction(async (tx) => {
      const locked = await tripsRepository.lock(tx, id);
      if (!locked) throw AppError.notFound('Chuyến xe');
      const before = (await tripsRepository.findById(id, tx))!;
      assertTripAccess(before, actor);
      assertTransition(locked.status, 'IN_PROGRESS');
      const now = new Date();
      const at = startedAt ?? now;
      if (at.getTime() > now.getTime() + 60_000) throw AppError.badRequest('Thời gian bắt đầu không được ở tương lai');
      if (at < new Date(before.requestedAt)) throw AppError.badRequest('Thời gian bắt đầu trước thời gian tạo chuyến');

      const vehicle = await tx.vehicle.findUniqueOrThrow({ where: { id: before.vehicle!.id } });
      if (vehicle.status === 'MAINTENANCE' || vehicle.status === 'OFFLINE' || vehicle.deactivatedAt) {
        throw AppError.invalidState('Phương tiện không sẵn sàng (bảo trì / ngừng hoạt động)');
      }
      await tx.trip.update({ where: { id }, data: { status: 'IN_PROGRESS', startedAt: at } });
      await tx.vehicle.update({ where: { id: vehicle.id }, data: { status: 'ON_TRIP' } });
      await tripsRepository.linkPositions(tx, id, vehicle.id, at, null);
      await tripsRepository.addHistory(tx, { tripId: id, previousStatus: locked.status, newStatus: 'IN_PROGRESS', changedBy: actor.id, changedAt: now });
      const after = (await tripsRepository.findById(id, tx))!;
      await audit({ userId: actor.id, action: 'START', entityType: 'trip', entityId: id, newValue: { startedAt: at }, ip }, tx);
      return after;
    });
    emitVehicle(trip.vehicle!.id, SocketEvents.VEHICLE_STATUS, { vehicleId: trip.vehicle!.id, status: 'ON_TRIP', tripId: trip.id });
    await notify(trip);
    return trip;
  },

  async complete(id: string, input: { endedAt?: Date; fareAmount?: number; notes?: string }, actor: AuthUser, ip?: string) {
    const settings = await getSettings();
    const trip = await prisma.$transaction(
      async (tx) => {
        const locked = await tripsRepository.lock(tx, id);
        if (!locked) throw AppError.notFound('Chuyến xe');
        const before = (await tripsRepository.findById(id, tx))!;
        assertTripAccess(before, actor);
        assertTransition(locked.status, 'COMPLETED');
        const now = new Date();
        const endedAt = input.endedAt ?? now;
        const startedAt = new Date(before.startedAt!);
        if (endedAt < startedAt) throw AppError.badRequest('Thời gian kết thúc phải sau thời gian bắt đầu');
        if (endedAt.getTime() > now.getTime() + 60_000) throw AppError.badRequest('Thời gian kết thúc không được ở tương lai');

        const vehicleId = before.vehicle!.id;
        await tripsRepository.linkPositions(tx, id, vehicleId, startedAt, endedAt);
        // Automatic distance & duration from the real GPS track (Journey Processing Service)
        const points = await gpsRepository.loadPoints(vehicleId, startedAt, endedAt, tx);
        const journey = processJourney(points, journeyConfigFrom(settings), { maxPoints: 2 });
        const distanceMeters = journey.summary.totalDistanceMeters;
        const durationSeconds = Math.round((endedAt.getTime() - startedAt.getTime()) / 1000);
        const fareAmount = input.fareAmount ?? computeFare(settings, distanceMeters, durationSeconds);

        await tx.trip.update({
          where: { id },
          data: {
            status: 'COMPLETED',
            endedAt,
            distanceMeters,
            durationSeconds,
            fareAmount,
            ...(input.notes ? { notes: before.notes ? `${before.notes}\n${input.notes}` : input.notes } : {}),
          },
        });
        await tx.vehicle.updateMany({ where: { id: vehicleId, status: 'ON_TRIP' }, data: { status: 'AVAILABLE' } });
        await tripsRepository.addHistory(tx, { tripId: id, previousStatus: locked.status, newStatus: 'COMPLETED', changedBy: actor.id, changedAt: now });
        const after = (await tripsRepository.findById(id, tx))!;
        await audit(
          {
            userId: actor.id,
            action: 'COMPLETE',
            entityType: 'trip',
            entityId: id,
            newValue: { endedAt, distanceMeters, durationSeconds, fareAmount, gpsPoints: journey.summary.validPoints },
            ip,
          },
          tx,
        );
        return after;
      },
      { timeout: 30_000 },
    );
    emitVehicle(trip.vehicle!.id, SocketEvents.VEHICLE_STATUS, { vehicleId: trip.vehicle!.id, status: 'AVAILABLE', tripId: null });
    await notify(trip);
    return trip;
  },

  async cancel(id: string, reason: string, actor: AuthUser, ip?: string) {
    const trip = await prisma.$transaction(async (tx) => {
      const locked = await tripsRepository.lock(tx, id);
      if (!locked) throw AppError.notFound('Chuyến xe');
      const before = (await tripsRepository.findById(id, tx))!;
      assertTripAccess(before, actor);
      if (actor.role === 'DRIVER' && locked.status === 'IN_PROGRESS') {
        throw AppError.forbidden('Tài xế không được hủy chuyến đang thực hiện, vui lòng liên hệ điều hành');
      }
      assertTransition(locked.status, 'CANCELLED');
      const now = new Date();
      await tx.trip.update({
        where: { id },
        data: {
          status: 'CANCELLED',
          cancelledAt: now,
          cancelReason: reason,
          ...(locked.status === 'IN_PROGRESS' ? { endedAt: now } : {}),
        },
      });
      if (before.vehicle && locked.status === 'IN_PROGRESS') {
        await tx.vehicle.updateMany({ where: { id: before.vehicle.id, status: 'ON_TRIP' }, data: { status: 'AVAILABLE' } });
      }
      await tripsRepository.addHistory(tx, { tripId: id, previousStatus: locked.status, newStatus: 'CANCELLED', changedBy: actor.id, reason, changedAt: now });
      const after = (await tripsRepository.findById(id, tx))!;
      await audit({ userId: actor.id, action: 'CANCEL', entityType: 'trip', entityId: id, oldValue: { status: locked.status }, newValue: { reason }, ip }, tx);
      return { after, wasRunning: locked.status === 'IN_PROGRESS' };
    });
    if (trip.wasRunning && trip.after.vehicle) {
      emitVehicle(trip.after.vehicle.id, SocketEvents.VEHICLE_STATUS, { vehicleId: trip.after.vehicle.id, status: 'AVAILABLE', tripId: null });
    }
    await notify(trip.after);
    return trip.after;
  },

  async statusHistory(id: string, user: AuthUser) {
    await this.get(id, user);
    return tripsRepository.history(id);
  },

  /** Journey (GeoJSON + playback points) built from the GPS points recorded during the trip. */
  async route(id: string, opts: { simplify: number; maxPoints: number }, user: AuthUser) {
    const trip = await this.get(id, user);
    const settings = await getSettings();
    if (!trip.vehicle || !trip.startedAt) {
      return { trip, journey: processJourney([], journeyConfigFrom(settings)) };
    }
    const from = new Date(trip.startedAt);
    const to = trip.endedAt ? new Date(trip.endedAt) : new Date();
    const points = await gpsRepository.loadPoints(trip.vehicle.id, from, to);
    const journey = processJourney(points, journeyConfigFrom(settings), {
      simplifyToleranceMeters: opts.simplify,
      maxPoints: opts.maxPoints,
    });
    return { trip, journey };
  },

  async statistics(id: string, user: AuthUser) {
    const { trip, journey } = await this.route(id, { simplify: 0, maxPoints: 2 }, user);
    const totalSeconds =
      trip.startedAt ? Math.round(((trip.endedAt ? new Date(trip.endedAt) : new Date()).getTime() - new Date(trip.startedAt).getTime()) / 1000) : 0;
    return {
      tripId: trip.id,
      tripCode: trip.tripCode,
      status: trip.status,
      startedAt: trip.startedAt,
      endedAt: trip.endedAt,
      totalDurationSeconds: trip.durationSeconds ?? totalSeconds,
      recordedDistanceMeters: trip.distanceMeters,
      fareAmount: trip.fareAmount,
      ...journey.summary,
      stops: journey.stops,
      gaps: journey.gaps,
    };
  },
};
