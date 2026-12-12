import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { api, bearer, tokenFor } from '../helpers/api';
import { createDevice, createFleetUnit, createUser, createVehicle, prisma, resetDatabase } from '../helpers/db';
import { straightTrack } from '../helpers/gps';
import { createStartedTrip } from '../helpers/trips';

const MIN = 60_000;
let dispatcher: string;
let admin: string;

beforeAll(async () => {
  await resetDatabase();
  dispatcher = await tokenFor((await createUser({ role: 'DISPATCHER' })).username);
  admin = await tokenFor((await createUser({ role: 'ADMIN' })).username);
});

afterAll(async () => {
  await prisma.$disconnect();
});

const post = (apiKey: string, body: object) => api().post('/api/gps/positions').set('X-API-Key', apiKey).send(body);
const postBatch = (apiKey: string, points: object[]) => api().post('/api/gps/positions/batch').set('X-API-Key', apiKey).send({ points });

function shuffle<T>(items: T[]): T[] {
  // deterministic permutation (stride through the array)
  const n = items.length;
  return Array.from({ length: n }, (_, i) => items[(i * 7 + 3) % n]);
}

describe('device authentication', () => {
  it('rejects a missing, unknown or revoked API key with 401', async () => {
    const vehicle = await createVehicle();
    const { apiKey } = await createDevice(vehicle.id, 'INACTIVE');
    const point = straightTrack(Date.now() - MIN, 1)[0];

    const missing = await api().post('/api/gps/positions').send(point);
    expect(missing.status).toBe(401);
    const bad = await post('tgps_this-key-does-not-exist-0000000000', point);
    expect(bad.status).toBe(401);
    expect(bad.body).toMatchObject({ success: false, error: { code: 'UNAUTHORIZED' } });
    const inactive = await post(apiKey, point);
    expect(inactive.status).toBe(401);
    expect(await prisma.gpsPosition.count({ where: { vehicleId: vehicle.id } })).toBe(0);
  });

  it('a key issued by POST /api/gps-devices works, and rotate-key invalidates the old one', async () => {
    const vehicle = await createVehicle();
    const created = await api().post('/api/gps-devices').set(bearer(admin)).send({ deviceCode: 'API-DEV-1', imei: '358240051111110', vehicleId: vehicle.id });
    expect(created.status).toBe(201);
    const key1: string = created.body.data.apiKey;
    expect(key1).toEqual(expect.any(String));

    const p1 = straightTrack(Date.now() - 2 * MIN, 1)[0];
    expect((await post(key1, p1)).status).toBe(201);

    const rotated = await api().post(`/api/gps-devices/${created.body.data.id}/rotate-key`).set(bearer(admin)).send();
    expect(rotated.status).toBe(200);
    const key2: string = rotated.body.data.apiKey;
    expect(key2).not.toBe(key1);

    const p2 = straightTrack(Date.now() - MIN, 1)[0];
    expect((await post(key1, p2)).status).toBe(401);
    expect((await post(key2, p2)).status).toBe(201);
  });
});

describe('POST /api/gps/positions (single)', () => {
  it('stores a point (201) and treats an identical re-send as a duplicate (200)', async () => {
    const unit = await createFleetUnit();
    const point = { ...straightTrack(Date.now() - 2 * MIN, 1)[0], heading: 90 };

    const first = await post(unit.apiKey, point);
    expect(first.status).toBe(201);
    expect(first.body.data).toMatchObject({ received: 1, accepted: 1, duplicates: 0, duplicate: false, lastPositionUpdated: true });
    expect(first.body.data.positions).toHaveLength(1);
    expect(first.body.data.positions[0].id).toEqual(expect.any(String));

    const again = await post(unit.apiKey, point);
    expect(again.status).toBe(200);
    expect(again.body.data).toMatchObject({ received: 1, accepted: 0, duplicates: 1, duplicate: true, lastPositionUpdated: false });

    expect(await prisma.gpsPosition.count({ where: { vehicleId: unit.vehicle.id } })).toBe(1);
    const device = await prisma.gpsDevice.findUniqueOrThrow({ where: { id: unit.device.id } });
    expect(device.lastSeenAt).not.toBeNull();
  });

  it('rejects out-of-range coordinates in validation (400)', async () => {
    const unit = await createFleetUnit();
    const base = straightTrack(Date.now() - MIN, 1)[0];
    for (const bad of [{ latitude: 91 }, { latitude: -90.5 }, { longitude: 181 }, { longitude: -200 }]) {
      const res = await post(unit.apiKey, { ...base, ...bad });
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    }
    const missing = await post(unit.apiKey, { recordedAt: base.recordedAt });
    expect(missing.status).toBe(400);
    expect(await prisma.gpsPosition.count({ where: { vehicleId: unit.vehicle.id } })).toBe(0);
  });

  it('rejects null-island coordinates and future timestamps (422 with reason)', async () => {
    const unit = await createFleetUnit();
    const nullIsland = await post(unit.apiKey, { latitude: 0, longitude: 0, recordedAt: new Date(Date.now() - MIN).toISOString() });
    expect(nullIsland.status).toBe(422);
    expect(nullIsland.body.error.details).toEqual([{ index: 0, reason: 'INVALID_COORDINATES' }]);

    const future = await post(unit.apiKey, { latitude: 10.77, longitude: 106.7, recordedAt: new Date(Date.now() + 10 * MIN).toISOString() });
    expect(future.status).toBe(422);
    expect(future.body.error.details).toEqual([{ index: 0, reason: 'TIMESTAMP_IN_FUTURE' }]);

    const mismatch = await post(unit.apiKey, { ...straightTrack(Date.now() - MIN, 1)[0], vehicleId: (await createVehicle()).id });
    expect(mismatch.status).toBe(422);
    expect(mismatch.body.error.details).toEqual([{ index: 0, reason: 'VEHICLE_MISMATCH' }]);

    expect(await prisma.gpsPosition.count({ where: { vehicleId: unit.vehicle.id } })).toBe(0);
  });

  it('a driver can send points from the driver app for the assigned vehicle', async () => {
    const unit = await createFleetUnit();
    const token = await tokenFor(unit.driverUser.username);
    const res = await api().post('/api/gps/positions').set(bearer(token)).send(straightTrack(Date.now() - MIN, 1)[0]);
    expect(res.status).toBe(201);
    const row = await prisma.gpsPosition.findFirstOrThrow({ where: { vehicleId: unit.vehicle.id } });
    expect(row.source).toBe('DRIVER_APP');
    expect(row.deviceId).toBeNull();

    // dispatchers are not GPS sources
    expect((await api().post('/api/gps/positions').set(bearer(dispatcher)).send(straightTrack(Date.now() - MIN, 1)[0])).status).toBe(403);
  });
});

describe('POST /api/gps/positions/batch', () => {
  it('accepts shuffled points and counts in-batch and stored duplicates', async () => {
    const unit = await createFleetUnit();
    const track = straightTrack(Date.now() - 10 * MIN, 10, 10, 100);

    // track[0] is already stored
    expect((await post(unit.apiKey, track[0])).status).toBe(201);

    const batch = shuffle([
      ...track.slice(1), // 9 new points
      track[0], // already in the database
      { ...track[3] }, // exact in-batch duplicate
      { ...track[5], latitude: track[5].latitude + 0.0001 }, // same timestamp, different position
    ]);
    const res = await postBatch(unit.apiKey, batch);
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ received: 12, accepted: 9, duplicates: 3, rejected: [], lastPositionUpdated: true });
    expect(res.body.data.positions).toBeUndefined();

    const rows = await prisma.gpsPosition.findMany({ where: { vehicleId: unit.vehicle.id }, orderBy: { recordedAt: 'asc' } });
    expect(rows).toHaveLength(10);
    expect(rows.map((r) => r.recordedAt.toISOString())).toEqual(track.map((p) => p.recordedAt));

    // current position = newest point regardless of arrival order
    const cur = await api().get(`/api/vehicles/${unit.vehicle.id}/current-position`).set(bearer(dispatcher));
    expect(cur.status).toBe(200);
    expect(cur.body.data.recordedAt).toBe(track[9].recordedAt);

    // re-sending the whole batch => everything is a duplicate, 200
    const again = await postBatch(unit.apiKey, batch);
    expect(again.status).toBe(200);
    expect(again.body.data).toMatchObject({ received: 12, accepted: 0, duplicates: 12 });
  });

  it('reports invalid points individually and stores the rest', async () => {
    const unit = await createFleetUnit();
    const track = straightTrack(Date.now() - 5 * MIN, 3);
    const res = await postBatch(unit.apiKey, [
      track[0],
      { latitude: 0, longitude: 0, recordedAt: new Date(Date.now() - 4 * MIN).toISOString() },
      track[1],
      { ...track[2], recordedAt: new Date(Date.now() + 3600_000).toISOString() },
    ]);
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({
      received: 4,
      accepted: 2,
      duplicates: 0,
      rejected: [
        { index: 1, reason: 'INVALID_COORDINATES' },
        { index: 3, reason: 'TIMESTAMP_IN_FUTURE' },
      ],
    });
  });

  it('rejects an empty batch or a batch with an out-of-range latitude (400)', async () => {
    const unit = await createFleetUnit();
    expect((await postBatch(unit.apiKey, [])).status).toBe(400);
    const track = straightTrack(Date.now() - 5 * MIN, 2);
    const res = await postBatch(unit.apiKey, [track[0], { ...track[1], latitude: 123 }]);
    expect(res.status).toBe(400);
    expect(await prisma.gpsPosition.count({ where: { vehicleId: unit.vehicle.id } })).toBe(0);
  });
});

describe('out-of-order data', () => {
  it('an older point arriving late never replaces the current position', async () => {
    const unit = await createFleetUnit();
    const [older, newer] = straightTrack(Date.now() - 5 * MIN, 2, 60, 500);

    expect((await post(unit.apiKey, newer)).status).toBe(201);
    const late = await post(unit.apiKey, older);
    expect(late.status).toBe(201);
    expect(late.body.data).toMatchObject({ accepted: 1, lastPositionUpdated: false });

    const cur = await api().get(`/api/vehicles/${unit.vehicle.id}/current-position`).set(bearer(dispatcher));
    expect(cur.status).toBe(200);
    expect(cur.body.data).toMatchObject({ vehicleId: unit.vehicle.id, recordedAt: newer.recordedAt });
    expect(cur.body.data.lat).toBeCloseTo(newer.latitude, 6);
    expect(cur.body.data.lng).toBeCloseTo(newer.longitude, 6);

    // both points are kept in the history
    expect(await prisma.gpsPosition.count({ where: { vehicleId: unit.vehicle.id } })).toBe(2);
  });

  it('current position is 404 before any GPS data', async () => {
    const unit = await createFleetUnit();
    const res = await api().get(`/api/vehicles/${unit.vehicle.id}/current-position`).set(bearer(dispatcher));
    expect(res.status).toBe(404);
  });
});

describe('trip linking', () => {
  it('points inside a running trip window get the trip id, points before it do not', async () => {
    const unit = await createFleetUnit();
    const startedAt = new Date(Date.now() - 10 * MIN);
    const trip = await createStartedTrip(dispatcher, unit.vehicle.id, unit.driver.id, startedAt);

    const inside = await post(unit.apiKey, straightTrack(Date.now() - 5 * MIN, 1)[0]);
    expect(inside.status).toBe(201);
    expect(inside.body.data.positions[0].tripId).toBe(trip.id);

    const beforeStart = await post(unit.apiKey, straightTrack(Date.now() - 15 * MIN, 1)[0]);
    expect(beforeStart.status).toBe(201);
    expect(beforeStart.body.data.positions[0].tripId).toBeNull();

    const cur = await api().get(`/api/vehicles/${unit.vehicle.id}/current-position`).set(bearer(dispatcher));
    expect(cur.body.data.tripId).toBe(trip.id);
  });

  it('late points that arrive after a trip ended are still linked to it', async () => {
    const unit = await createFleetUnit();
    const startedAt = new Date(Date.now() - 20 * MIN);
    const trip = await createStartedTrip(dispatcher, unit.vehicle.id, unit.driver.id, startedAt);
    const endedAt = new Date(Date.now() - 5 * MIN);
    expect((await api().post(`/api/trips/${trip.id}/complete`).set(bearer(dispatcher)).send({ endedAt })).status).toBe(200);

    const late = await postBatch(unit.apiKey, straightTrack(Date.now() - 15 * MIN, 3, 10, 100));
    expect(late.status).toBe(201);
    expect(await prisma.gpsPosition.count({ where: { tripId: trip.id } })).toBe(3);

    const after = await post(unit.apiKey, straightTrack(Date.now() - 2 * MIN, 1)[0]);
    expect(after.body.data.positions[0].tripId).toBeNull();
  });
});
