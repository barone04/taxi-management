import type { NextFunction, Request, Response } from 'express';
import { Prisma } from '@prisma/client';
import { ZodError } from 'zod';
import { logger } from '../config/logger';
import { AppError } from '../utils/errors';

export function notFoundHandler(req: Request, _res: Response, next: NextFunction) {
  next(new AppError(404, 'NOT_FOUND', `Không tìm thấy endpoint ${req.method} ${req.path}`));
}

function fromPostgres(code: string | undefined, constraint: string | undefined): AppError | null {
  // Raw query errors surface the PostgreSQL SQLSTATE
  if (code === '23505') {
    if (constraint?.startsWith('trips_one_active_per_vehicle')) {
      return AppError.conflict('Phương tiện đang có chuyến xe khác chưa hoàn thành');
    }
    if (constraint?.startsWith('trips_one_active_per_driver')) {
      return AppError.conflict('Tài xế đang có chuyến xe khác chưa hoàn thành');
    }
    return AppError.conflict('Dữ liệu bị trùng lặp', { constraint });
  }
  if (code === '23503') return AppError.badRequest('Dữ liệu tham chiếu không tồn tại', { constraint });
  if (code === '23514') return AppError.badRequest('Dữ liệu vi phạm ràng buộc hợp lệ', { constraint });
  if (code === '22P02') return AppError.badRequest('Định dạng dữ liệu không hợp lệ');
  return null;
}

export function mapError(err: unknown): AppError {
  if (err instanceof AppError) return err;
  if (err instanceof ZodError) {
    return new AppError(400, 'VALIDATION_ERROR', 'Dữ liệu không hợp lệ', err.issues.map((i) => ({
      path: i.path.join('.'),
      message: i.message,
    })));
  }
  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    const meta = (err.meta ?? {}) as Record<string, unknown>;
    if (err.code === 'P2002') {
      const target = meta.target;
      const t = Array.isArray(target) ? target.join(',') : String(target ?? '');
      const mapped = fromPostgres('23505', t);
      if (mapped && t.startsWith('trips_one_active')) return mapped;
      return AppError.conflict('Dữ liệu bị trùng lặp', { fields: target });
    }
    if (err.code === 'P2025') return AppError.notFound();
    if (err.code === 'P2003') return AppError.badRequest('Dữ liệu tham chiếu không tồn tại');
    if (err.code === 'P2010') {
      const pgCode = meta.code as string | undefined;
      const message = String(meta.message ?? '');
      const constraint = /constraint "([^"]+)"/.exec(message)?.[1];
      const mapped = fromPostgres(pgCode, constraint);
      if (mapped) return mapped;
    }
  }
  if (err && typeof err === 'object' && 'type' in err && (err as { type: string }).type === 'entity.parse.failed') {
    return AppError.badRequest('JSON không hợp lệ');
  }
  if (err && typeof err === 'object' && 'type' in err && (err as { type: string }).type === 'entity.too.large') {
    return new AppError(413 as number, 'BAD_REQUEST', 'Dữ liệu gửi lên quá lớn');
  }
  return new AppError(500, 'INTERNAL_ERROR', 'Lỗi hệ thống, vui lòng thử lại sau');
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction) {
  const appErr = mapError(err);
  if (appErr.status >= 500) {
    logger.error({ err, requestId: req.requestId, path: req.path }, 'unhandled error');
  } else {
    logger.debug({ code: appErr.code, path: req.path }, appErr.message);
  }
  res.status(appErr.status).json({
    success: false,
    error: { code: appErr.code, message: appErr.message, details: appErr.details },
    requestId: req.requestId,
  });
}
