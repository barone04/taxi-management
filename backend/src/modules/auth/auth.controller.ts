import type { Request, Response } from 'express';
import type { z } from 'zod';
import { env } from '../../config/env';
import { resolveUserFromToken } from '../../middlewares/auth.middleware';
import { ok, requireUser, type Ctx } from '../../utils/api-router';
import { AppError } from '../../utils/errors';
import type { changePasswordSchema, loginSchema, refreshSchema } from './auth.schema';
import { authService } from './auth.service';

export const REFRESH_COOKIE = 'tms_rt';

function setRefreshCookie(res: Response, token: string, expiresAt: string) {
  res.cookie(REFRESH_COOKIE, token, {
    httpOnly: true,
    secure: env.COOKIE_SECURE,
    sameSite: 'strict',
    path: '/api/auth',
    expires: new Date(expiresAt),
  });
}

function readRefreshToken(req: Request, bodyToken?: string) {
  return bodyToken ?? (req.cookies?.[REFRESH_COOKIE] as string | undefined);
}

export const authController = {
  async login({ req, res, body, ip }: Ctx<z.output<typeof loginSchema>, unknown, unknown>) {
    const result = await authService.login(body.username, body.password, { ip, userAgent: req.get('user-agent') });
    setRefreshCookie(res, result.refreshToken, result.refreshTokenExpiresAt);
    return ok(result);
  },

  async refresh({ req, res, body, ip }: Ctx<z.output<typeof refreshSchema>, unknown, unknown>) {
    const token = readRefreshToken(req, body.refreshToken);
    if (!token) throw AppError.unauthorized('Thiếu refresh token');
    const result = await authService.refresh(token, { userAgent: req.get('user-agent'), ip });
    setRefreshCookie(res, result.refreshToken, result.refreshTokenExpiresAt);
    return ok(result);
  },

  async logout({ req, res, body, ip }: Ctx<z.output<typeof refreshSchema>, unknown, unknown>) {
    const token = readRefreshToken(req, body.refreshToken);
    let user;
    const h = req.headers.authorization;
    if (h?.startsWith('Bearer ')) user = await resolveUserFromToken(h.slice(7)).catch(() => undefined);
    await authService.logout(token, user, ip);
    res.clearCookie(REFRESH_COOKIE, { path: '/api/auth' });
    return ok({ loggedOut: true });
  },

  async me(ctx: Ctx<unknown, unknown, unknown>) {
    return ok(await authService.me(requireUser(ctx).id));
  },

  async changePassword(ctx: Ctx<z.output<typeof changePasswordSchema>, unknown, unknown>) {
    await authService.changePassword(requireUser(ctx), ctx.body.currentPassword, ctx.body.newPassword, ctx.ip);
    return ok({ changed: true });
  },
};
