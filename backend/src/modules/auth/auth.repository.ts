import { prisma, type Db } from '../../database/prisma';

export const authRepository = {
  findUserForLogin(identifier: string) {
    return prisma.user.findFirst({
      where: {
        OR: [
          { username: { equals: identifier, mode: 'insensitive' } },
          { email: { equals: identifier, mode: 'insensitive' } },
        ],
      },
      include: { role: true, driver: { select: { id: true } } },
    });
  },

  findUserById(id: string) {
    return prisma.user.findUnique({ where: { id }, include: { role: true, driver: { select: { id: true } } } });
  },

  createRefreshToken(db: Db, data: { userId: string; tokenHash: string; expiresAt: Date; userAgent?: string }) {
    return db.refreshToken.create({ data });
  },

  findRefreshToken(tokenHash: string) {
    return prisma.refreshToken.findUnique({ where: { tokenHash } });
  },

  revokeRefreshToken(db: Db, id: string) {
    return db.refreshToken.updateMany({ where: { id, revokedAt: null }, data: { revokedAt: new Date() } });
  },

  revokeAllForUser(db: Db, userId: string) {
    return db.refreshToken.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
  },

  touchLastLogin(userId: string) {
    return prisma.user.update({ where: { id: userId }, data: { lastLoginAt: new Date() } });
  },

  deleteExpiredTokens() {
    return prisma.refreshToken.deleteMany({ where: { expiresAt: { lt: new Date(Date.now() - 86_400_000) } } });
  },

  async profile(userId: string) {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: {
        role: true,
        driver: {
          include: {
            assignments: {
              where: { unassignedAt: null },
              include: { vehicle: { select: { id: true, vehicleCode: true, licensePlate: true, status: true } } },
            },
          },
        },
      },
    });
    return user;
  },

  updatePassword(userId: string, passwordHash: string) {
    return prisma.user.update({ where: { id: userId }, data: { passwordHash } });
  },
};
