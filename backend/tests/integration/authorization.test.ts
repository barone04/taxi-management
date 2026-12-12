import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { api, bearer, tokenFor } from '../helpers/api';
import { createFleetUnit, createUser, prisma, resetDatabase } from '../helpers/db';
import { createTrip } from '../helpers/trips';

let admin: string;
let dispatcher: string;
let driverA: string;
let unitA: Awaited<ReturnType<typeof createFleetUnit>>;
let unitB: Awaited<ReturnType<typeof createFleetUnit>>;
let tripA: { id: string };
let tripB: { id: string };

beforeAll(async () => {
  await resetDatabase();
  admin = await tokenFor((await createUser({ role: 'ADMIN' })).username);
  dispatcher = await tokenFor((await createUser({ role: 'DISPATCHER' })).username);
  unitA = await createFleetUnit();
  unitB = await createFleetUnit();
  driverA = await tokenFor(unitA.driverUser.username);
  tripA = await createTrip(dispatcher, { vehicleId: unitA.vehicle.id, driverId: unitA.driver.id });
  tripB = await createTrip(dispatcher, { vehicleId: unitB.vehicle.id, driverId: unitB.driver.id });
});

afterAll(async () => {
  await prisma.$disconnect();
});

const newVehicle = {
  vehicleCode: 'AUTHZ-01',
  licensePlate: '51F-123.45',
  brand: 'Kia',
  model: 'Morning',
  seatCapacity: 4,
  manufactureYear: 2023,
};

describe('authentication required', () => {
  it.each([
    ['get', '/api/trips'],
    ['post', '/api/trips'],
    ['get', '/api/vehicles'],
    ['get', '/api/drivers'],
    ['get', '/api/users'],
  ] as const)('%s %s without token -> 401', async (method, path) => {
    const res = await api()[method](path);
    expect(res.status).toBe(401);
    expect(res.body).toMatchObject({ success: false, error: { code: 'UNAUTHORIZED' } });
  });

  it('a device API key is not accepted on user endpoints', async () => {
    const res = await api().get('/api/trips').set('X-API-Key', unitA.apiKey);
    expect(res.status).toBe(401);
  });

  it('unknown endpoint -> 404 in the standard error format', async () => {
    const res = await api().get('/api/does-not-exist').set(bearer(admin));
    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({ success: false, error: { code: 'NOT_FOUND' } });
  });
});

describe('role based access control', () => {
  it('DRIVER cannot create trips (403)', async () => {
    const res = await api()
      .post('/api/trips')
      .set(bearer(driverA))
      .send({ pickupAddress: 'abc street', dropoffAddress: 'def street' });
    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({ success: false, error: { code: 'FORBIDDEN' } });
  });

  it('DRIVER cannot list vehicles (403)', async () => {
    expect((await api().get('/api/vehicles').set(bearer(driverA))).status).toBe(403);
  });

  it('DRIVER cannot read the GPS history of a vehicle (403)', async () => {
    const res = await api()
      .get(`/api/gps/vehicles/${unitA.vehicle.id}/history`)
      .query({ from: new Date(Date.now() - 3600_000).toISOString(), to: new Date().toISOString() })
      .set(bearer(driverA));
    expect(res.status).toBe(403);
  });

  it('DISPATCHER cannot create vehicles (403) but ADMIN can (201)', async () => {
    const denied = await api().post('/api/vehicles').set(bearer(dispatcher)).send(newVehicle);
    expect(denied.status).toBe(403);
    expect(await prisma.vehicle.count({ where: { vehicleCode: 'AUTHZ-01' } })).toBe(0);

    const ok = await api().post('/api/vehicles').set(bearer(admin)).send(newVehicle);
    expect(ok.status).toBe(201);
    expect(ok.body.data).toMatchObject({ vehicleCode: 'AUTHZ-01', licensePlate: '51F-123.45' });
  });

  it('DISPATCHER can list vehicles and create trips', async () => {
    expect((await api().get('/api/vehicles').set(bearer(dispatcher))).status).toBe(200);
    const res = await api().post('/api/trips').set(bearer(dispatcher)).send({ pickupAddress: 'abc street', dropoffAddress: 'def street' });
    expect(res.status).toBe(201);
  });
});

describe('drivers only see their own trips', () => {
  it('trip list is filtered to the driver', async () => {
    const res = await api().get('/api/trips').set(bearer(driverA));
    expect(res.status).toBe(200);
    const ids = res.body.data.map((t: { id: string }) => t.id);
    expect(ids).toEqual([tripA.id]);
    expect(res.body.meta.total).toBe(1);
  });

  it('a driverId filter cannot be used to see other drivers trips', async () => {
    const res = await api().get('/api/trips').query({ driverId: unitB.driver.id }).set(bearer(driverA));
    expect(res.status).toBe(200);
    expect(res.body.data.map((t: { id: string }) => t.id)).toEqual([tripA.id]);
  });

  it('own trip -> 200, other trip -> 403', async () => {
    const own = await api().get(`/api/trips/${tripA.id}`).set(bearer(driverA));
    expect(own.status).toBe(200);
    expect(own.body.data.driver.id).toBe(unitA.driver.id);

    const other = await api().get(`/api/trips/${tripB.id}`).set(bearer(driverA));
    expect(other.status).toBe(403);
    expect(other.body.error.code).toBe('FORBIDDEN');

    for (const sub of ['route', 'statistics', 'status-history']) {
      expect((await api().get(`/api/trips/${tripB.id}/${sub}`).set(bearer(driverA))).status).toBe(403);
    }
  });

  it('a driver cannot start someone elses trip', async () => {
    const res = await api().post(`/api/trips/${tripB.id}/start`).set(bearer(driverA)).send({});
    expect(res.status).toBe(403);
    const t = await prisma.trip.findUniqueOrThrow({ where: { id: tripB.id } });
    expect(t.status).toBe('ASSIGNED');
  });

  it('dispatcher sees all trips', async () => {
    const res = await api().get('/api/trips').set(bearer(dispatcher));
    expect(res.status).toBe(200);
    expect(res.body.meta.total).toBeGreaterThanOrEqual(3);
  });
});
