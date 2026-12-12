import pino from 'pino';
import { env } from './env';

/**
 * Structured JSON logger. Sensitive fields are redacted so passwords, tokens
 * and API keys never reach the logs.
 */
export const logger = pino({
  level: env.isTest ? 'silent' : env.LOG_LEVEL,
  base: { service: 'taxi-backend' },
  timestamp: pino.stdTimeFunctions.isoTime,
  redact: {
    paths: [
      'req.headers.authorization',
      'req.headers.cookie',
      'req.headers["x-api-key"]',
      'res.headers["set-cookie"]',
      '*.password',
      '*.passwordHash',
      '*.refreshToken',
      '*.accessToken',
      '*.apiKey',
    ],
    censor: '[REDACTED]',
  },
});
