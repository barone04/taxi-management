import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { api } from '../helpers/api';
import { createFleetUnit, prisma, resetDatabase } from '../helpers/db';
import { straightTrack } from '../helpers/gps';
import { applyGpsRetention } from '../../src/services/jobs.service';
import { invalidateSettingsCache } from '../../src/services/settings.service';

const DAY = 86_400_000;

beforeAll(async () => {
  await resetDatabase();
});

afterAll(async () => {
  await prisma.systemSetting.deleteMany({ where: { key: 'gps.retentionDays' } });
  invalidateSettingsCache();
  await prisma.$disconnect();
});

async function setRetention(days: number) {
  await prisma.systemSetting.upsert({
    where: { key: 'gps.retentionDays' },
    create: { key: 'gps.retentionDays', value: days },
    update: { value: days },
  });
  invalidateSettingsCache();
}

describe('GPS retention job', () => {
  it('deletes positions older than gps.retentionDays but keeps each vehicle last position', async () => {
    const active = await createFleetUnit();
    const stale = await createFleetUnit(); // only has old points: its last position must survive

    const old = straightTrack(Date.now() - 5 * DAY, 5);
    const recent = straightTrack(Date.now() - 10 * 60_000, 5);
    for (const [unit, points] of [[active, [...old, ...recent]], [stale, old]] as const) {
      const res = await api().post('/api/gps/positions/batch').set('X-API-Key', unit.apiKey).send({ points });
      expect(res.status).toBe(201);
      expect(res.body.data.accepted).toBe(points.length);
    }
    expect(await prisma.gpsPosition.count()).toBe(15);

    await setRetention(0); // 0 = disabled
    expect(await applyGpsRetention()).toBe(0);

    await setRetention(2);
    const deleted = await applyGpsRetention();
    // active: 5 old deleted; stale: 4 old deleted, newest kept as its last known position
    expect(deleted).toBe(9);
    expect(await prisma.gpsPosition.count({ where: { vehicleId: active.vehicle.id } })).toBe(5);
    const staleLeft = await prisma.gpsPosition.findMany({ where: { vehicleId: stale.vehicle.id } });
    expect(staleLeft).toHaveLength(1);
    expect(staleLeft[0].recordedAt.toISOString()).toBe(old[old.length - 1].recordedAt);
    expect(await prisma.vehicleLastPosition.count()).toBe(2);

    expect(await applyGpsRetention()).toBe(0); // idempotent
  });
});
