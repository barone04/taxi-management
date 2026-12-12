import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../config/env';
import { prisma } from '../database/prisma';
import type { AuthUser, RoleName } from '../types/auth';
import { AppError } from '../utils/errors';
import { sha256 } from '../utils/crypto';

export interface AccessTokenPayload {
  sub: string;
  role: RoleName;
  typ: 'access';
}

/** Verify an access token and load the (still active) user from PostgreSQL. */
export async function resolveUserFromToken(token: string): Promise<AuthUser> {
  let payload: AccessTokenPayload;
  try {
    payload = jwt.verify(token, env.JWT_ACCESS_SECRET, { algorithms: ['HS256'] }) as AccessTokenPayload;
  } catch (err) {
    if (err instanceof jwt.TokenExpiredError) {
      throw new AppError(401, 'TOKEN_EXPIRED', 'Phiên đăng nhập đã hết hạn');
    }
    throw AppError.unauthorized('Token không hợp lệ');
  }
  if (payload.typ !== 'access') throw AppError.unauthorized('Token không hợp lệ');

  const user = await prisma.user.findUnique({
    where: { id: payload.sub },
    select: {
      id: true,
      username: true,
      fullName: true,
      isActive: true,
      role: { select: { name: true } },
      driver: { select: { id: true } },
    },
  });
  if (!user || !user.isActive) throw AppError.unauthorized('Tài khoản không tồn tại hoặc đã bị khóa');
  return {
    id: user.id,
    username: user.username,
    fullName: user.fullName,
    role: user.role.name as RoleName,
    driverId: user.driver?.id ?? null,
  };
}

function bearer(req: Request): string | null {
  const h = req.headers.authorization;
  if (!h || !h.startsWith('Bearer ')) return null;
  return h.slice(7).trim() || null;
}

export async function authenticateUser(req: Request, _res: Response, next: NextFunction) {
  const token = bearer(req);
  if (!token) return next(AppError.unauthorized());
  try {
    req.user = await resolveUserFromToken(token);
    next();
  } catch (e) {
    next(e);
  }
}

/** Authenticate a GPS device with its dedicated API key (header `X-API-Key`). */
export async function authenticateDevice(req: Request, _res: Response, next: NextFunction) {
  const key = req.header('x-api-key');
  if (!key) return next(AppError.unauthorized('Thiếu API key của thiết bị GPS'));
  try {
    const device = await prisma.gpsDevice.findUnique({
      where: { apiKeyHash: sha256(key) },
      select: { id: true, deviceCode: true, vehicleId: true, status: true },
    });
    if (!device || device.status !== 'ACTIVE') throw AppError.unauthorized('API key thiết bị không hợp lệ');
    if (!device.vehicleId) throw AppError.forbidden('Thiết bị GPS chưa được gắn vào phương tiện');
    req.device = { deviceId: device.id, deviceCode: device.deviceCode, vehicleId: device.vehicleId };
    next();
  } catch (e) {
    next(e);
  }
}

/** Accept either a device API key or a user JWT (driver app). */
export function authenticateUserOrDevice(req: Request, res: Response, next: NextFunction) {
  if (req.header('x-api-key')) return authenticateDevice(req, res, next);
  return authenticateUser(req, res, next);
}

/** Role based access control. Devices are allowed through only when `allowDevice` is set. */
export function authorize(roles: RoleName[] | undefined, allowDevice = false) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (req.device) return allowDevice ? next() : next(AppError.forbidden());
    if (!req.user) return next(AppError.unauthorized());
    if (roles && roles.length && !roles.includes(req.user.role)) return next(AppError.forbidden());
    next();
  };
}
