import type { Prisma } from '@prisma/client';
import { prisma, type Db } from '../../database/prisma';
import { skipTake } from '../../utils/pagination';
import type { z } from 'zod';
import type { listDevicesQuery } from './gps-devices.schema';

export const deviceSelect = {
  id: true,
  deviceCode: true,
  imei: true,
  apiKeyPrefix: true,
  status: true,
  lastSeenAt: true,
  createdAt: true,
  updatedAt: true,
  vehicle: { select: { id: true, vehicleCode: true, licensePlate: true } },
} satisfies Prisma.GpsDeviceSelect;

export const gpsDevicesRepository = {
  async list(q: z.output<typeof listDevicesQuery>) {
    const where: Prisma.GpsDeviceWhereInput = {
      ...(q.status ? { status: q.status } : {}),
      ...(q.attached === true ? { vehicleId: { not: null } } : {}),
      ...(q.attached === false ? { vehicleId: null } : {}),
      ...(q.search
        ? {
            OR: [
              { deviceCode: { contains: q.search, mode: 'insensitive' } },
              { imei: { contains: q.search } },
              { vehicle: { licensePlate: { contains: q.search, mode: 'insensitive' } } },
            ],
          }
        : {}),
    };
    const [items, total] = await prisma.$transaction([
      prisma.gpsDevice.findMany({ where, select: deviceSelect, orderBy: q.sortBy === 'lastSeenAt' ? { lastSeenAt: { sort: q.sortOrder, nulls: 'last' } } : { [q.sortBy]: q.sortOrder }, ...skipTake(q.page, q.pageSize) }),
      prisma.gpsDevice.count({ where }),
    ]);
    return { items, total };
  },

  findById(id: string, db: Db = prisma) {
    return db.gpsDevice.findUnique({ where: { id }, select: deviceSelect });
  },
};
