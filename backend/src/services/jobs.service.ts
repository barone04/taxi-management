import { logger } from '../config/logger';
import { prisma } from '../database/prisma';
import { trackingService } from '../modules/tracking/tracking.service';
import { emitToOps } from './realtime.service';
import { getSettings } from './settings.service';

/**
 * Lightweight in-process background jobs:
 *  - signal watchdog: notifies operators when a vehicle stops sending GPS
 *    (independent of any browser being open)
 *  - GPS retention: removes raw GPS older than `gps.retentionDays`
 *  - token cleanup
 */
const timers: NodeJS.Timeout[] = [];
const lastSignal = new Map<string, string>();

export async function signalWatchdogTick() {
  const { items } = await trackingService.list({});
  for (const v of items) {
    const prev = lastSignal.get(v.vehicleId);
    if (prev && prev !== v.signal.status) {
      emitToOps('vehicle:signal', {
        vehicleId: v.vehicleId,
        licensePlate: v.licensePlate,
        status: v.signal.status,
        previousStatus: prev,
        lastRecordedAt: v.signal.lastRecordedAt,
        at: new Date().toISOString(),
      });
      if (v.signal.status === 'LOST') logger.info({ vehicleId: v.vehicleId, plate: v.licensePlate }, 'vehicle GPS signal lost');
    }
    lastSignal.set(v.vehicleId, v.signal.status);
  }
}

/** Delete raw GPS points older than the retention period, in bounded chunks. */
export async function applyGpsRetention(): Promise<number> {
  const s = await getSettings(true);
  const days = s['gps.retentionDays'];
  if (!days) return 0;
  let total = 0;
  for (;;) {
    const n = await prisma.$executeRaw`
      DELETE FROM gps_positions WHERE id IN (
        SELECT g.id FROM gps_positions g
        WHERE g.recorded_at < now() - make_interval(days => ${days}::int)
          AND NOT EXISTS (SELECT 1 FROM vehicle_last_positions lp WHERE lp.gps_position_id = g.id)
        LIMIT 10000)`;
    total += n;
    if (n < 10000) break;
  }
  if (total) logger.info({ deleted: total, retentionDays: days }, 'gps retention applied');
  return total;
}

function every(ms: number, name: string, fn: () => Promise<unknown>) {
  const run = () => fn().catch((err) => logger.error({ err, job: name }, 'background job failed'));
  timers.push(setInterval(run, ms));
}

export function startJobs() {
  every(15_000, 'signal-watchdog', signalWatchdogTick);
  every(6 * 3600_000, 'gps-retention', applyGpsRetention);
  every(24 * 3600_000, 'token-cleanup', () =>
    prisma.refreshToken.deleteMany({ where: { expiresAt: { lt: new Date(Date.now() - 86_400_000) } } }),
  );
  logger.info('background jobs started');
}

export function stopJobs() {
  timers.splice(0).forEach(clearInterval);
}
