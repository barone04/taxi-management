import type { Prisma } from '@prisma/client';
import { prisma, type Db } from '../../database/prisma';
import { skipTake } from '../../utils/pagination';
import type { ListUsersQuery } from './users.schema';

export const userSelect = {
  id: true,
  username: true,
  email: true,
  fullName: true,
  isActive: true,
  lastLoginAt: true,
  createdAt: true,
  updatedAt: true,
  role: { select: { id: true, name: true } },
  driver: { select: { id: true, driverCode: true, fullName: true } },
} satisfies Prisma.UserSelect;

export const usersRepository = {
  async list(q: ListUsersQuery) {
    const where: Prisma.UserWhereInput = {
      ...(q.role ? { role: { name: q.role } } : {}),
      ...(q.isActive !== undefined ? { isActive: q.isActive } : {}),
      ...(q.search
        ? {
            OR: [
              { username: { contains: q.search, mode: 'insensitive' } },
              { email: { contains: q.search, mode: 'insensitive' } },
              { fullName: { contains: q.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const [items, total] = await prisma.$transaction([
      prisma.user.findMany({
        where,
        select: userSelect,
        orderBy: { [q.sortBy]: q.sortOrder },
        ...skipTake(q.page, q.pageSize),
      }),
      prisma.user.count({ where }),
    ]);
    return { items, total };
  },

  findById(id: string, db: Db = prisma) {
    return db.user.findUnique({ where: { id }, select: userSelect });
  },

  roleByName(name: string, db: Db = prisma) {
    return db.role.findUniqueOrThrow({ where: { name } });
  },

  listRoles() {
    return prisma.role.findMany({ orderBy: { id: 'asc' } });
  },
};
