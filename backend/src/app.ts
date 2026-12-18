import crypto from 'node:crypto';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import pinoHttp from 'pino-http';
import swaggerUi from 'swagger-ui-express';
import { env } from './config/env';
import { logger } from './config/logger';
import { buildOpenApiDocument } from './docs/registry';
import { errorHandler, notFoundHandler } from './middlewares/error.middleware';
import { apiLimiter } from './middlewares/rate-limit.middleware';
import { auditLogsRoutes } from './modules/audit-logs/audit-logs.routes';
import { authRoutes } from './modules/auth/auth.routes';
import { driversRoutes } from './modules/drivers/drivers.routes';
import { gpsDevicesRoutes } from './modules/gps-devices/gps-devices.routes';
import { gpsRoutes } from './modules/gps/gps.routes';
import { healthRouter } from './modules/health/health.routes';
import { reportsRoutes } from './modules/reports/reports.routes';
import { settingsRoutes } from './modules/settings/settings.routes';
import { sqlConsoleRoutes } from './modules/sql-console/sql-console.routes';
import { trackingRoutes } from './modules/tracking/tracking.routes';
import { tripsRoutes } from './modules/trips/trips.routes';
import { usersRoutes } from './modules/users/users.routes';
import { vehiclesRoutes } from './modules/vehicles/vehicles.routes';
import './types/auth';

// BigInt (e.g. gps_positions.id) is serialised as a string in JSON
// eslint-disable-next-line @typescript-eslint/no-explicit-any
(BigInt.prototype as any).toJSON = function toJSON() {
  return this.toString();
};

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  if (env.TRUST_PROXY) app.set('trust proxy', 1);

  app.use((req, res, next) => {
    req.requestId = (req.header('x-request-id') ?? crypto.randomUUID()).slice(0, 64);
    res.setHeader('X-Request-Id', req.requestId);
    next();
  });
  app.use(
    pinoHttp({
      logger,
      genReqId: (req) => (req as express.Request).requestId ?? crypto.randomUUID(),
      autoLogging: { ignore: (req) => (req.url ?? '').startsWith('/health') },
      serializers: {
        req: (req) => ({ id: req.id, method: req.method, url: req.url?.split('?')[0] }),
        res: (res) => ({ statusCode: res.statusCode }),
      },
    }),
  );
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          // Swagger UI needs inline styles/scripts on /api/docs only
          ...helmet.contentSecurityPolicy.getDefaultDirectives(),
          'script-src': ["'self'", "'unsafe-inline'"],
          'img-src': ["'self'", 'data:', 'https:'],
        },
      },
    }),
  );
  app.use(cors({ origin: env.corsOrigins, credentials: true }));
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());

  app.use(healthRouter);

  const openapi = buildOpenApiDocument();
  app.get('/api/docs.json', (_req, res) => res.json(openapi));
  app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(openapi, { customSiteTitle: 'Taxi TMS API' }));

  app.use('/api', apiLimiter);
  for (const r of [
    authRoutes,
    usersRoutes,
    vehiclesRoutes,
    driversRoutes,
    tripsRoutes,
    gpsRoutes,
    gpsDevicesRoutes,
    trackingRoutes,
    reportsRoutes,
    settingsRoutes,
    auditLogsRoutes,
    sqlConsoleRoutes,
  ]) {
    app.use(r.basePath, r.router);
  }

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
