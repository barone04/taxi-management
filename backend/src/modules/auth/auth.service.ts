import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { env } from '../../config/env';
import { prisma } from '../../database/prisma';
import { audit } from '../../services/audit.service';
import type { AuthUser, RoleName } from '../../types/auth';
import { randomToken, sha256 } from '../../utils/crypto';
import { AppError } from '../../utils/errors';
import { authRepository } from './auth.repository';

export const BCRYPT_ROUNDS = 10;

export function hashPassword(password: string) {
  return bcrypt.hash(password, BCRYPT_ROUNDS);
}

// Constant dummy hash so that unknown usernames take as long as wrong passwords
const DUMMY_HASH = bcrypt.hashSync('dummy-password-for-timing', BCRYPT_ROUNDS);

export function signAccessToken(user: { id: string; role: RoleName }) {
  return jwt.sign({ sub: user.id, role: user.role, typ: 'access' }, env.JWT_ACCESS_SECRET, {
    algorithm: 'HS256',
    expiresIn: env.JWT_ACCESS_TTL as jwt.SignOptions['expiresIn'],
  });
}

function accessTtlSeconds(): number {
  const decoded = jwt.decode(signAccessToken({ id: 'x', role: 'ADMIN' })) as { iat: number; exp: number };
  return decoded.exp - decoded.iat;
}

async function issueTokens(user: { id: string; role: RoleName }, userAgent?: string) {
  const refreshToken = randomToken(48);
  const expiresAt = new Date(Date.now() + env.JWT_REFRESH_TTL_DAYS * 86_400_000);
  await authRepository.createRefreshToken(prisma, {
    userId: user.id,
    tokenHash: sha256(refreshToken),
    expiresAt,
    userAgent: userAgent?.slice(0, 255),
  });
  return {
    accessToken: signAccessToken(user),
    expiresIn: accessTtlSeconds(),
    refreshToken,
    refreshTokenExpiresAt: expiresAt.toISOString(),
  };
}

function toAuthUser(u: {
  id: string;
  username: string;
  fullName: string;
  role: { name: string };
  driver: { id: string } | null;
}): AuthUser {
  return { id: u.id, username: u.username, fullName: u.fullName, role: u.role.name as RoleName, driverId: u.driver?.id ?? null };
}

export const authService = {
  async login(username: string, password: string, meta: { ip?: string; userAgent?: string }) {
    const user = await authRepository.findUserForLogin(username);
    const okPassword = await bcrypt.compare(password, user?.passwordHash ?? DUMMY_HASH);
    if (!user || !okPassword || !user.isActive) {
      await audit({
        userId: user?.id ?? null,
        action: 'LOGIN_FAILED',
        entityType: 'auth',
        entityId: user?.id ?? null,
        newValue: { username: username.slice(0, 50), reason: !user ? 'unknown_user' : !okPassword ? 'bad_password' : 'inactive' },
        ip: meta.ip,
      });
      if (user && okPassword && !user.isActive) throw AppError.forbidden('Tài khoản đã bị khóa');
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Tên đăng nhập hoặc mật khẩu không đúng');
    }
    const authUser = toAuthUser(user);
    const tokens = await issueTokens(authUser, meta.userAgent);
    await authRepository.touchLastLogin(user.id);
    await audit({ userId: user.id, action: 'LOGIN', entityType: 'auth', entityId: user.id, ip: meta.ip });
    return { ...tokens, user: authUser };
  },

  async refresh(refreshToken: string, meta: { userAgent?: string; ip?: string }) {
    const record = await authRepository.findRefreshToken(sha256(refreshToken));
    if (!record) throw AppError.unauthorized('Refresh token không hợp lệ');
    if (record.revokedAt) {
      // Token reuse => possible theft: revoke the whole family for this user.
      await authRepository.revokeAllForUser(prisma, record.userId);
      await audit({ userId: record.userId, action: 'REFRESH_TOKEN_REUSE', entityType: 'auth', entityId: record.userId, ip: meta.ip });
      throw AppError.unauthorized('Refresh token đã bị thu hồi');
    }
    if (record.expiresAt.getTime() < Date.now()) throw AppError.unauthorized('Refresh token đã hết hạn');

    const user = await authRepository.findUserById(record.userId);
    if (!user || !user.isActive) throw AppError.unauthorized('Tài khoản không tồn tại hoặc đã bị khóa');

    const revoked = await authRepository.revokeRefreshToken(prisma, record.id);
    if (revoked.count === 0) throw AppError.unauthorized('Refresh token đã được sử dụng');
    const authUser = toAuthUser(user);
    const tokens = await issueTokens(authUser, meta.userAgent);
    return { ...tokens, user: authUser };
  },

  async logout(refreshToken: string | undefined, user: AuthUser | undefined, ip?: string) {
    if (refreshToken) {
      const record = await authRepository.findRefreshToken(sha256(refreshToken));
      if (record) await authRepository.revokeRefreshToken(prisma, record.id);
    }
    if (user) await audit({ userId: user.id, action: 'LOGOUT', entityType: 'auth', entityId: user.id, ip });
  },

  async me(userId: string) {
    const u = await authRepository.profile(userId);
    if (!u) throw AppError.notFound('Người dùng');
    const assignment = u.driver?.assignments[0];
    return {
      id: u.id,
      username: u.username,
      email: u.email,
      fullName: u.fullName,
      role: u.role.name,
      isActive: u.isActive,
      lastLoginAt: u.lastLoginAt,
      driver: u.driver
        ? {
            id: u.driver.id,
            driverCode: u.driver.driverCode,
            fullName: u.driver.fullName,
            status: u.driver.status,
            currentVehicle: assignment?.vehicle ?? null,
          }
        : null,
    };
  },

  async changePassword(user: AuthUser, currentPassword: string, newPassword: string, ip?: string) {
    const u = await authRepository.findUserById(user.id);
    if (!u || !(await bcrypt.compare(currentPassword, u.passwordHash))) {
      throw AppError.badRequest('Mật khẩu hiện tại không đúng');
    }
    await authRepository.updatePassword(user.id, await hashPassword(newPassword));
    await authRepository.revokeAllForUser(prisma, user.id);
    await audit({ userId: user.id, action: 'CHANGE_PASSWORD', entityType: 'user', entityId: user.id, ip });
  },
};
