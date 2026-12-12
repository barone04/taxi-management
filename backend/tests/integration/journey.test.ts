import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { api, bearer, tokenFor } from '../helpers/api';
import { createFleetUnit, createUser, prisma, resetDatabase } from '../helpers/db';
import { straightTrack } from '../helpers/gps';
import { createStartedTrip, createTrip } from '../helpers/trips';

const MIN = 60_000;
const DAY = 86_400_000;
const TZ_OFFSET_MS = 7 * 3600_000; // Asia/Ho_Chi_Minh, no DST

let dispatcher: string;
let unitA: Awaited<ReturnType<typeof createFleetUnit>>;
let unitB: Awaited<ReturnType<typeof createFleetUnit>>;
let completed: { id: string; tripCode: string };
let assignedOld: { id: string; tripCode: string };
let pending: { id: string; tripCode: string };
let base: number;
let startedAt: Date;
let endedAt: Date;
let oldRequestedAt: Date;

const localDate = (d: Date) => new Date(d.getTime() + TZ_OFFSET_MS).toISOString().slice(0, 10);

beforeAll(async () => {
  await resetDatabase();
  dispatcher = await tokenFor((await createUser({ role: 'DISPATCHER' })).username);
  unitA = await createFleetUnit({ licensePlate: '51A-111.11' });
  unitB = await createFleetUnit({ licensePlate: '30K-222.22' });

  base = Math.floor(Date.now() / 1000) * 1000;
  startedAt = new Date(base - 30 * MIN);
  endedAt = new Date(base - 10 * MIN);

  // Completed trip on vehicle A with a 5 min track, a 4 min signal gap and another 5 min track
  completed = await createStartedTrip(dispatcher, unitA.vehicle.id, unitA.driver.id, startedAt);
  const leg1 = straightTrack(base - 29 * MIN, 31, 10, 100); // 29:00 .. 24:00
  const leg2 = straightTrack(base - 20 * MIN, 31, 10, 100, { lat: 10.772, lng: 106.73 }); // 20:00 .. 15:00
  const res = await api().post('/api/gps/positions/batch').set('X-API-Key', unitA.apiKey).send({ points: [...leg2, ...leg1] });
  if (res.status !== 201 || res.body.data.accepted !== 62) throw new Error(`gps batch failed: ${JSON.stringify(res.body)}`);
  const done = await api().post(`/api/trips/${completed.id}/complete`).set(bearer(dispatcher)).send({ endedAt: endedAt.toISOString() });
  if (done.status !== 200) throw new Error(`complete failed: ${JSON.stringify(done.body)}`);

  // Assigned trip on vehicle B requested 3 days ago, and a pending trip without a vehicle
  oldRequestedAt = new Date(base - 3 * DAY);
  assignedOld = await createTrip(dispatcher, { vehicleId: unitB.vehicle.id, driverId: unitB.driver.id, requestedAt: oldRequestedAt });
  pending = await createTrip(dispatcher, { customerName: 'Nguyen Van Pending' });
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('GET /api/trips/:id/route', () => {
  it('returns a GeoJSON FeatureCollection with start, end, actual and estimated features', async () => {
    const res = await api().get(`/api/trips/${completed.id}/route`).set(bearer(dispatcher));
    expect(res.status).toBe(200);
    const { trip, journey } = res.body.data;
    expect(trip).toMatchObject({ id: completed.id, status: 'COMPLETED' });
    expect(journey.geojson.type).toBe('FeatureCollection');

    const kinds = journey.geojson.features.map((f: { properties: { kind: string } }) => f.properties.kind);
    expect(kinds).toEqual(expect.arrayContaining(['start', 'end', 'actual', 'estimated']));
    expect(kinds.filter((k: string) => k === 'actual')).toHaveLength(2);

    const start = journey.geojson.features.find((f: { properties: { kind: string } }) => f.properties.kind === 'start');
    expect(start.geometry.type).toBe('Point');
    expect(start.properties.time).toBe(new Date(base - 29 * MIN).toISOString());
    const end = journey.geojson.features.find((f: { properties: { kind: string } }) => f.properties.kind === 'end');
    expect(end.properties.time).toBe(new Date(base - 15 * MIN).toISOString());

    const actual = journey.geojson.features.find((f: { properties: { kind: string } }) => f.properties.kind === 'actual');
    expect(actual.geometry.type).toBe('LineString');
    // [lng, lat] order
    expect(actual.geometry.coordinates[0][0]).toBeCloseTo(106.698, 3);
    expect(actual.geometry.coordinates[0][1]).toBeCloseTo(10.772, 3);

    expect(journey.points).toHaveLength(62);
    expect(journey.summary).toMatchObject({ validPoints: 62, gapCount: 1 });
  });

  it('supports simplification and down-sampling of the response', async () => {
    const res = await api().get(`/api/trips/${completed.id}/route`).query({ simplify: 10, maxPoints: 20 }).set(bearer(dispatcher));
    expect(res.status).toBe(200);
    const { journey } = res.body.data;
    expect(journey.points).toHaveLength(20);
    expect(journey.display).toMatchObject({ simplifyToleranceMeters: 10, returnedPoints: 20, downsampled: true });
    const actual = journey.geojson.features.filter((f: { properties: { kind: string } }) => f.properties.kind === 'actual');
    for (const f of actual) expect(f.geometry.coordinates).toHaveLength(2); // straight legs
  });

  it('is empty for a trip that has not started', async () => {
    const res = await api().get(`/api/trips/${pending.id}/route`).set(bearer(dispatcher));
    expect(res.status).toBe(200);
    expect(res.body.data.journey.geojson.features).toEqual([]);
    expect(res.body.data.journey.summary.totalPoints).toBe(0);
  });

  it('the assigned driver can read the route of their trip', async () => {
    const token = await tokenFor(unitA.driverUser.username);
    expect((await api().get(`/api/trips/${completed.id}/route`).set(bearer(token))).status).toBe(200);
  });
});

describe('GET /api/trips/:id/statistics', () => {
  it('returns duration, distances, gaps and fare', async () => {
    const res = await api().get(`/api/trips/${completed.id}/statistics`).set(bearer(dispatcher));
    expect(res.status).toBe(200);
    const s = res.body.data;
    expect(s).toMatchObject({
      tripId: completed.id,
      tripCode: completed.tripCode,
      status: 'COMPLETED',
      totalDurationSeconds: 20 * 60,
      validPoints: 62,
      gapCount: 1,
      signalLostSeconds: 240,
    });
    expect(s.distanceMeters).toBeCloseTo(6000, -1); // 2 legs x 30 x 100 m
    expect(s.estimatedDistanceMeters).toBeGreaterThan(0);
    expect(s.recordedDistanceMeters).toBeCloseTo(s.totalDistanceMeters, 1);
    expect(s.fareAmount).toBeGreaterThan(0);
    expect(s.gaps).toHaveLength(1);
    expect(s.movingSeconds + s.stoppedSeconds + s.signalLostSeconds).toBe(s.durationSeconds);
  });
});

describe('GET /api/gps/vehicles/:id/history', () => {
  const window = () => ({ from: new Date(base - 60 * MIN).toISOString(), to: new Date(base).toISOString() });

  it('returns the processed journey and the trips in the window', async () => {
    const res = await api().get(`/api/gps/vehicles/${unitA.vehicle.id}/history`).query(window()).set(bearer(dispatcher));
    expect(res.status).toBe(200);
    const d = res.body.data;
    expect(d.vehicle).toMatchObject({ id: unitA.vehicle.id, licensePlate: '51A-111.11' });
    expect(d.journey.summary.validPoints).toBe(62);
    expect(d.journey.geojson.type).toBe('FeatureCollection');
    expect(d.trips.map((t: { id: string }) => t.id)).toEqual([completed.id]);
  });

  it('only includes points inside [from, to]', async () => {
    const res = await api()
      .get(`/api/gps/vehicles/${unitA.vehicle.id}/history`)
      .query({ from: new Date(base - 29 * MIN).toISOString(), to: new Date(base - 24 * MIN - 1).toISOString() })
      .set(bearer(dispatcher));
    expect(res.status).toBe(200);
    expect(res.body.data.journey.summary.validPoints).toBe(30);
  });

  it('format=raw returns paginated raw rows', async () => {
    const res = await api()
      .get(`/api/gps/vehicles/${unitA.vehicle.id}/history`)
      .query({ ...window(), format: 'raw', pageSize: 50 })
      .set(bearer(dispatcher));
    expect(res.status).toBe(200);
    expect(res.body.data.points).toHaveLength(50);
    expect(res.body.meta).toEqual({ page: 1, pageSize: 50, total: 62, totalPages: 2 });
    expect(res.body.data.points[0]).toMatchObject({ tripId: completed.id, source: 'DEVICE' });
  });

  it('validates the window', async () => {
    const inverted = await api()
      .get(`/api/gps/vehicles/${unitA.vehicle.id}/history`)
      .query({ from: new Date(base).toISOString(), to: new Date(base - MIN).toISOString() })
      .set(bearer(dispatcher));
    expect(inverted.status).toBe(400);
    const missing = await api().get(`/api/gps/vehicles/${unitA.vehicle.id}/history`).set(bearer(dispatcher));
    expect(missing.status).toBe(400);
    const unknown = await api().get('/api/gps/vehicles/00000000-0000-4000-8000-000000000000/history').query(window()).set(bearer(dispatcher));
    expect(unknown.status).toBe(404);
  });
});

describe('GET /api/trips filters', () => {
  const ids = (res: { body: { data: Array<{ id: string }> } }) => res.body.data.map((t) => t.id).sort();

  it('filters by license plate (partial, case-insensitive)', async () => {
    const res = await api().get('/api/trips').query({ licensePlate: '51a-111' }).set(bearer(dispatcher));
    expect(res.status).toBe(200);
    expect(ids(res)).toEqual([completed.id]);
  });

  it('filters by one or several statuses', async () => {
    const one = await api().get('/api/trips').query({ status: 'COMPLETED' }).set(bearer(dispatcher));
    expect(ids(one)).toEqual([completed.id]);
    const many = await api().get('/api/trips').query({ status: 'PENDING,ASSIGNED' }).set(bearer(dispatcher));
    expect(ids(many)).toEqual([assignedOld.id, pending.id].sort());
    const bad = await api().get('/api/trips').query({ status: 'FLYING' }).set(bearer(dispatcher));
    expect(bad.status).toBe(400);
  });

  it('filters by local date', async () => {
    const res = await api().get('/api/trips').query({ date: localDate(oldRequestedAt) }).set(bearer(dispatcher));
    expect(res.status).toBe(200);
    expect(ids(res)).toEqual([assignedOld.id]);
    const none = await api().get('/api/trips').query({ date: localDate(new Date(base - 10 * DAY)) }).set(bearer(dispatcher));
    expect(none.body.data).toEqual([]);
    expect(none.body.meta.total).toBe(0);
  });

  it('filters by time range, vehicle and trip code; paginates', async () => {
    const range = await api()
      .get('/api/trips')
      .query({ from: new Date(base - 4 * DAY).toISOString(), to: new Date(base - 2 * DAY).toISOString() })
      .set(bearer(dispatcher));
    expect(ids(range)).toEqual([assignedOld.id]);

    const byVehicle = await api().get('/api/trips').query({ vehicleId: unitB.vehicle.id }).set(bearer(dispatcher));
    expect(ids(byVehicle)).toEqual([assignedOld.id]);

    const byCode = await api().get('/api/trips').query({ tripCode: pending.tripCode }).set(bearer(dispatcher));
    expect(ids(byCode)).toEqual([pending.id]);

    const search = await api().get('/api/trips').query({ search: 'Pending' }).set(bearer(dispatcher));
    expect(ids(search)).toEqual([pending.id]);

    const page = await api().get('/api/trips').query({ pageSize: 2, page: 2, sortBy: 'requestedAt', sortOrder: 'asc' }).set(bearer(dispatcher));
    expect(page.body.meta).toEqual({ page: 2, pageSize: 2, total: 3, totalPages: 2 });
    expect(ids(page)).toEqual([pending.id]);
  });
});
