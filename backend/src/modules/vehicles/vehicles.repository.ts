import { Prisma } from '@prisma/client';
import { prisma, type Db } from '../../database/prisma';
import { skipTake } from '../../utils/pagination';
import type { ListVehiclesQuery } from './vehicles.schema';

export const vehicleInclude = {
  assignments: {
    where: { unassignedAt: null },
    include: { driver: { select: { id: true, driverCode: true, fullName: true, phone: true, status: true } } },
  },
  gpsDevice: { select: { id: true, deviceCode: true, imei: true, status: true, lastSeenAt: true } },
  lastPosition: { select: { recordedAt: true, receivedAt: true, speedKmh: true, heading: true } },
} satisfies Prisma.VehicleInclude;

export type VehicleWithRelations = Prisma.VehicleGetPayload<{ include: typeof vehicleInclude }>;

export function toVehicleDto(v: VehicleWithRelations) {
  const { assignments, ...rest } = v;
  return { ...rest, currentDriver: assignments[0]?.driver ?? null, assignedAt: assignments[0]?.assignedAt ?? null };
}

export interface PositionRow {
  vehicleId: string;
  gpsPositionId: string;
  tripId: string | null;
  lat: number;
  lng: number;
  speedKmh: number | null;
  heading: number | null;
  accuracy: number | null;
  recordedAt: Date;
  receivedAt: Date;
}

export const vehiclesRepository = {
  async list(q: ListVehiclesQuery) {
    const where: Prisma.VehicleWhereInput = {
      ...(q.includeDeactivated ? {} : { deactivatedAt: null }),
      ...(q.status ? { status: q.status } : {}),
      ...(q.brand ? { brand: { equals: q.brand, mode: 'insensitive' } } : {}),
      ...(q.search
        ? {
            OR: [
              { vehicleCode: { contains: q.search, mode: 'insensitive' } },
              { licensePlate: { contains: q.search, mode: 'insensitive' } },
              { brand: { contains: q.search, mode: 'insensitive' } },
              { model: { contains: q.search, mode: 'insensitive' } },
              {
                assignments: {
                  some: { unassignedAt: null, driver: { fullName: { contains: q.search, mode: 'insensitive' } } },
                },
              },
            ],
          }
        : {}),
    };
    const [items, total] = await prisma.$transaction([
      prisma.vehicle.findMany({ where, include: vehicleInclude, orderBy: { [q.sortBy]: q.sortOrder }, ...skipTake(q.page, q.pageSize) }),
      prisma.vehicle.count({ where }),
    ]);
    return { items, total };
  },

  findById(id: string, db: Db = prisma) {
    return db.vehicle.findUnique({ where: { id }, include: vehicleInclude });
  },

  async currentPosition(vehicleId: string): Promise<PositionRow | null> {
    const rows = await prisma.$queryRaw<PositionRow[]>`
      SELECT vehicle_id AS "vehicleId", gps_position_id::text AS "gpsPositionId", trip_id AS "tripId",
             ST_Y(location::geometry) AS lat, ST_X(location::geometry) AS lng,
             speed_kmh AS "speedKmh", heading, accuracy, recorded_at AS "recordedAt", received_at AS "receivedAt"
      FROM vehicle_last_positions WHERE vehicle_id = ${vehicleId}::uuid`;
    return rows[0] ?? null;
  },

  activeTrip(vehicleId: string, db: Db = prisma) {
    return db.trip.findFirst({
      where: { vehicleId, status: { in: ['ASSIGNED', 'IN_PROGRESS'] } },
      select: { id: true, tripCode: true, status: true },
    });
  },

  assignments(vehicleId: string) {
    return prisma.vehicleAssignment.findMany({
      where: { vehicleId },
      orderBy: { assignedAt: 'desc' },
      include: {
        driver: { select: { id: true, driverCode: true, fullName: true } },
        assignedByUser: { select: { id: true, username: true, fullName: true } },
      },
    });
  },
};
