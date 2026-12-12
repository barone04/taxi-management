import type { Prisma } from '@prisma/client';
import { prisma, type Db } from '../../database/prisma';
import { skipTake } from '../../utils/pagination';
import type { ListDriversQuery } from './drivers.schema';

export const driverInclude = {
  user: { select: { id: true, username: true, isActive: true } },
  assignments: {
    where: { unassignedAt: null },
    include: { vehicle: { select: { id: true, vehicleCode: true, licensePlate: true, status: true } } },
  },
  _count: { select: { trips: { where: { status: 'COMPLETED' } } } },
} satisfies Prisma.DriverInclude;

type DriverWithRelations = Prisma.DriverGetPayload<{ include: typeof driverInclude }>;

export function toDriverDto(d: DriverWithRelations) {
  const { assignments, _count, licenseExpiryDate, ...rest } = d;
  return {
    ...rest,
    licenseExpiryDate: licenseExpiryDate.toISOString().slice(0, 10),
    licenseExpired: licenseExpiryDate.getTime() < Date.now(),
    currentVehicle: assignments[0]?.vehicle ?? null,
    totalCompletedTrips: _count.trips,
  };
}

export const driversRepository = {
  async list(q: ListDriversQuery) {
    const where: Prisma.DriverWhereInput = {
      ...(q.status ? { status: q.status } : {}),
      ...(q.licenseExpiringWithinDays !== undefined
        ? { licenseExpiryDate: { lte: new Date(Date.now() + q.licenseExpiringWithinDays * 86_400_000) } }
        : {}),
      ...(q.hasVehicle === true ? { assignments: { some: { unassignedAt: null } } } : {}),
      ...(q.hasVehicle === false ? { assignments: { none: { unassignedAt: null } } } : {}),
      ...(q.search
        ? {
            OR: [
              { driverCode: { contains: q.search, mode: 'insensitive' } },
              { fullName: { contains: q.search, mode: 'insensitive' } },
              { phone: { contains: q.search } },
              { email: { contains: q.search, mode: 'insensitive' } },
              { licenseNumber: { contains: q.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const [items, total] = await prisma.$transaction([
      prisma.driver.findMany({ where, include: driverInclude, orderBy: { [q.sortBy]: q.sortOrder }, ...skipTake(q.page, q.pageSize) }),
      prisma.driver.count({ where }),
    ]);
    return { items, total };
  },

  findById(id: string, db: Db = prisma) {
    return db.driver.findUnique({ where: { id }, include: driverInclude });
  },

  assignments(driverId: string) {
    return prisma.vehicleAssignment.findMany({
      where: { driverId },
      orderBy: { assignedAt: 'desc' },
      include: {
        vehicle: { select: { id: true, vehicleCode: true, licensePlate: true } },
        assignedByUser: { select: { id: true, username: true, fullName: true } },
      },
    });
  },

  stats(driverId: string) {
    return prisma.trip.groupBy({
      by: ['status'],
      where: { driverId },
      _count: true,
      _sum: { distanceMeters: true, fareAmount: true },
    });
  },
};
