import rateLimit, { ipKeyGenerator } from 'express-rate-limit';
import { env } from '../config/env';

const common = {
  windowMs: env.RATE_LIMIT_WINDOW_MS,
  standardHeaders: 'draft-7' as const,
  legacyHeaders: false,
  skip: () => env.isTest,
  message: {
    success: false,
    error: { code: 'TOO_MANY_REQUESTS', message: 'Quá nhiều yêu cầu, vui lòng thử lại sau' },
  },
};

export const apiLimiter = rateLimit({ ...common, limit: env.RATE_LIMIT_MAX });

export const authLimiter = rateLimit({ ...common, limit: env.AUTH_RATE_LIMIT_MAX, skipSuccessfulRequests: true });

/** GPS devices are limited per API key rather than per IP (many devices may share a NAT). */
export const gpsLimiter = rateLimit({
  ...common,
  limit: env.GPS_RATE_LIMIT_MAX,
  keyGenerator: (req) => {
    const credential = req.header('x-api-key') ?? req.header('authorization');
    return credential ? `cred:${credential.slice(-32)}` : ipKeyGenerator(req.ip ?? '0.0.0.0');
  },
});
