import { Router } from 'express';
import { prisma } from '../../database/prisma';

const startedAt = new Date();

/** Liveness (process up) and readiness (PostgreSQL + PostGIS reachable). */
export const healthRouter = Router()
  .get('/health/live', (_req, res) => {
    res.json({ status: 'ok', uptimeSeconds: Math.round(process.uptime()), startedAt });
  })
  .get(['/health', '/health/ready', '/api/health'], async (_req, res) => {
    const t0 = Date.now();
    try {
      const [row] = await prisma.$queryRaw<Array<{ postgis: string; now: Date }>>`SELECT postgis_lib_version() AS postgis, now()`;
      res.json({
        status: 'ok',
        database: { status: 'up', latencyMs: Date.now() - t0, postgis: row.postgis, time: row.now },
        uptimeSeconds: Math.round(process.uptime()),
        version: process.env.npm_package_version ?? '1.0.0',
      });
    } catch {
      res.status(503).json({ status: 'error', database: { status: 'down' } });
    }
  });
