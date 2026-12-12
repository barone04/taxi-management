import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { api, bearer, tokenFor } from '../helpers/api';
import { createDriver, createFleetUnit, createUser, createVehicle, prisma, resetDatabase } from '../helpers/db';
import { straightTrack } from '../helpers/gps';
import { createTrip } from '../helpers/trips';
import { computeFare, SETTING_DEFAULTS, type Settings } from '../../src/services/settings.service';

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

describe('create + assign', () => {
  it('creates a PENDING trip with a trip code and history', async () => {
    const res = await api()
      .post('/api/trips')
      .set(bearer(dispatcher))
      .send({
        pickupAddress: '1 Le Loi, Quan 1',
        dropoffAddress: 'San bay Tan Son Nhat',
        pickupLocation: { lat: 10.772, lng: 106.698 },
        customerPhone: '0901234567',
      });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({
      status: 'PENDING',
      tripCode: expect.stringMatching(/^TR\d{6}-\d{6}$/),
      vehicle: null,
      driver: null,
      pickupLocation: { lat: 10.772, lng: 106.698 },
    });
    const history = await prisma.tripStatusHistory.findMany({ where: { tripId: res.body.data.id } });
    expect(history.map((h) => h.newStatus)).toEqual(['PENDING']);
  });

  it('validates the body (400)', async () => {
    const res = await api().post('/api/trips').set(bearer(dispatcher)).send({ pickupAddress: 'x' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.details).toEqual(expect.arrayContaining([expect.objectContaining({ path: 'dropoffAddress' })]));
  });

  it('assigns vehicle + driver', async () => {
    const unit = await createFleetUnit();
    const trip = await createTrip(dispatcher);
    const res = await api()
      .post(`/api/trips/${trip.id}/assign`)
      .set(bearer(dispatcher))
      .send({ vehicleId: unit.vehicle.id, driverId: unit.driver.id });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      status: 'ASSIGNED',
      vehicle: { id: unit.vehicle.id },
      driver: { id: unit.driver.id },
      assignedAt: expect.any(String),
    });
  });

  it('resolves the vehicle from the driver current assignment', async () => {
    const unit = await createFleetUnit();
    const trip = await createTrip(dispatcher);
    const res = await api().post(`/api/trips/${trip.id}/assign`).set(bearer(dispatcher)).send({ driverId: unit.driver.id });
    expect(res.status).toBe(200);
    expect(res.body.data.vehicle.id).toBe(unit.vehicle.id);
  });

  it('creating with vehicle + driver assigns immediately', async () => {
    const unit = await createFleetUnit();
    const trip = await createTrip(dispatcher, { vehicleId: unit.vehicle.id, driverId: unit.driver.id });
    expect(trip.status).toBe('ASSIGNED');
  });
});

describe('assignment conflicts', () => {
  it('vehicle already on an ASSIGNED trip -> 409', async () => {
    const unit = await createFleetUnit();
    const other = await createDriver();
    await createTrip(dispatcher, { vehicleId: unit.vehicle.id, driverId: unit.driver.id });
    const trip2 = await createTrip(dispatcher);
    const res = await api()
      .post(`/api/trips/${trip2.id}/assign`)
      .set(bearer(dispatcher))
      .send({ vehicleId: unit.vehicle.id, driverId: other.driver.id });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('CONFLICT');
    expect((await prisma.trip.findUniqueOrThrow({ where: { id: trip2.id } })).status).toBe('PENDING');
  });

  it('concurrent assignment of one vehicle to different trips: exactly one wins, the rest get 409', async () => {
    const unit = await createFleetUnit();
    const drivers = await Promise.all([createDriver(), createDriver(), createDriver(), createDriver()]);
    const trips = await Promise.all(drivers.map(() => createTrip(dispatcher)));
    const results = await Promise.all(
      trips.map((t, i) =>
        api()
          .post(`/api/trips/${t.id}/assign`)
          .set(bearer(dispatcher))
          .send({ vehicleId: unit.vehicle.id, driverId: drivers[i].driver.id }),
      ),
    );
    const statuses = results.map((r) => r.status).sort();
    expect(statuses).toEqual([200, 409, 409, 409]);
    const active = await prisma.trip.count({ where: { vehicleId: unit.vehicle.id, status: { in: ['ASSIGNED', 'IN_PROGRESS'] } } });
    expect(active).toBe(1);
  });

  it('concurrent assignment of one driver to different trips: exactly one wins', async () => {
    const { driver } = await createDriver();
    const vehicles = await Promise.all([createVehicle(), createVehicle(), createVehicle()]);
    const trips = await Promise.all(vehicles.map(() => createTrip(dispatcher)));
    const results = await Promise.all(
      trips.map((t, i) =>
        api().post(`/api/trips/${t.id}/assign`).set(bearer(dispatcher)).send({ vehicleId: vehicles[i].id, driverId: driver.id }),
      ),
    );
    expect(results.map((r) => r.status).sort()).toEqual([200, 409, 409]);
    expect(await prisma.trip.count({ where: { driverId: driver.id, status: 'ASSIGNED' } })).toBe(1);
  });

  it('driver already on an IN_PROGRESS trip -> 409', async () => {
    const unit = await createFleetUnit();
    const spare = await createVehicle();
    const t1 = await createTrip(dispatcher, { vehicleId: unit.vehicle.id, driverId: unit.driver.id });
    expect((await api().post(`/api/trips/${t1.id}/start`).set(bearer(dispatcher)).send({})).status).toBe(200);

    const trip2 = await createTrip(dispatcher);
    const res = await api()
      .post(`/api/trips/${trip2.id}/assign`)
      .set(bearer(dispatcher))
      .send({ vehicleId: spare.id, driverId: unit.driver.id });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('CONFLICT');
  });

  it('creating a trip directly on a busy vehicle -> 409', async () => {
    const unit = await createFleetUnit();
    const other = await createDriver();
    await createTrip(dispatcher, { vehicleId: unit.vehicle.id, driverId: unit.driver.id });
    const res = await api()
      .post('/api/trips')
      .set(bearer(dispatcher))
      .send({ pickupAddress: 'abc street', dropoffAddress: 'def street', vehicleId: unit.vehicle.id, driverId: other.driver.id });
    expect(res.status).toBe(409);
  });

  it('vehicle in MAINTENANCE -> 422', async () => {
    const vehicle = await createVehicle({ status: 'MAINTENANCE' });
    const { driver } = await createDriver();
    const trip = await createTrip(dispatcher);
    const res = await api()
      .post(`/api/trips/${trip.id}/assign`)
      .set(bearer(dispatcher))
      .send({ vehicleId: vehicle.id, driverId: driver.id });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('INVALID_STATE');
  });

  it('driver on leave -> 422', async () => {
    const vehicle = await createVehicle();
    const { driver } = await createDriver({ status: 'ON_LEAVE' });
    const trip = await createTrip(dispatcher);
    const res = await api()
      .post(`/api/trips/${trip.id}/assign`)
      .set(bearer(dispatcher))
      .send({ vehicleId: vehicle.id, driverId: driver.id });
    expect(res.status).toBe(422);
  });

  it('unknown trip -> 404, malformed id -> 400', async () => {
    const unit = await createFleetUnit();
    const missing = await api()
      .post('/api/trips/00000000-0000-4000-8000-000000000000/assign')
      .set(bearer(dispatcher))
      .send({ vehicleId: unit.vehicle.id });
    expect(missing.status).toBe(404);
    const malformed = await api().get('/api/trips/not-a-uuid').set(bearer(dispatcher));
    expect(malformed.status).toBe(400);
  });
});

describe('state machine', () => {
  it('cannot complete or start a PENDING trip (422)', async () => {
    const trip = await createTrip(dispatcher);
    const complete = await api().post(`/api/trips/${trip.id}/complete`).set(bearer(dispatcher)).send({});
    expect(complete.status).toBe(422);
    expect(complete.body.error.code).toBe('INVALID_STATE');
    expect(complete.body.error.details).toEqual({ from: 'PENDING', to: 'COMPLETED' });

    const start = await api().post(`/api/trips/${trip.id}/start`).set(bearer(dispatcher)).send({});
    expect(start.status).toBe(422);
  });

  it('cancel requires a reason (400) and a cancelled trip cannot change any more (422)', async () => {
    const trip = await createTrip(dispatcher);
    const noReason = await api().post(`/api/trips/${trip.id}/cancel`).set(bearer(dispatcher)).send({});
    expect(noReason.status).toBe(400);
    expect(noReason.body.error.code).toBe('VALIDATION_ERROR');
    const blank = await api().post(`/api/trips/${trip.id}/cancel`).set(bearer(dispatcher)).send({ reason: '   ' });
    expect(blank.status).toBe(400);

    const ok = await api().post(`/api/trips/${trip.id}/cancel`).set(bearer(dispatcher)).send({ reason: 'Khach huy chuyen' });
    expect(ok.status).toBe(200);
    expect(ok.body.data).toMatchObject({ status: 'CANCELLED', cancelReason: 'Khach huy chuyen', cancelledAt: expect.any(String) });

    const again = await api().post(`/api/trips/${trip.id}/cancel`).set(bearer(dispatcher)).send({ reason: 'Lan nua' });
    expect(again.status).toBe(422);
    const unit = await createFleetUnit();
    const reassign = await api().post(`/api/trips/${trip.id}/assign`).set(bearer(dispatcher)).send({ vehicleId: unit.vehicle.id });
    expect(reassign.status).toBe(422);
  });

  it('cancelling an IN_PROGRESS trip frees the vehicle', async () => {
    const unit = await createFleetUnit();
    const trip = await createTrip(dispatcher, { vehicleId: unit.vehicle.id, driverId: unit.driver.id });
    await api().post(`/api/trips/${trip.id}/start`).set(bearer(dispatcher)).send({});
    expect((await prisma.vehicle.findUniqueOrThrow({ where: { id: unit.vehicle.id } })).status).toBe('ON_TRIP');
    const res = await api().post(`/api/trips/${trip.id}/cancel`).set(bearer(dispatcher)).send({ reason: 'Xe hong giua duong' });
    expect(res.status).toBe(200);
    expect(res.body.data.endedAt).toEqual(expect.any(String));
    expect((await prisma.vehicle.findUniqueOrThrow({ where: { id: unit.vehicle.id } })).status).toBe('AVAILABLE');
  });

  it('a driver cannot cancel a trip that is in progress (403)', async () => {
    const unit = await createFleetUnit();
    const driverToken = await tokenFor(unit.driverUser.username);
    const trip = await createTrip(dispatcher, { vehicleId: unit.vehicle.id, driverId: unit.driver.id });
    expect((await api().post(`/api/trips/${trip.id}/start`).set(bearer(driverToken)).send({})).status).toBe(200);
    const res = await api().post(`/api/trips/${trip.id}/cancel`).set(bearer(driverToken)).send({ reason: 'Toi ban viec' });
    expect(res.status).toBe(403);
  });
});

describe('start + complete with GPS', () => {
  it('computes distance / duration / fare from the GPS track and records the full history', async () => {
    const unit = await createFleetUnit();
    const base = Math.floor(Date.now() / 1000) * 1000;
    const startedAt = new Date(base - 20 * MIN);
    const endedAt = new Date(base - 5 * MIN);

    const trip = await createTrip(dispatcher, { requestedAt: new Date(base - 30 * MIN) });
    const assign = await api()
      .post(`/api/trips/${trip.id}/assign`)
      .set(bearer(dispatcher))
      .send({ vehicleId: unit.vehicle.id, driverId: unit.driver.id });
    expect(assign.status).toBe(200);

    const start = await api().post(`/api/trips/${trip.id}/start`).set(bearer(dispatcher)).send({ startedAt: startedAt.toISOString() });
    expect(start.status).toBe(200);
    expect(start.body.data).toMatchObject({ status: 'IN_PROGRESS', startedAt: startedAt.toISOString() });
    const onTrip = await api().get(`/api/vehicles/${unit.vehicle.id}`).set(bearer(dispatcher));
    expect(onTrip.body.data.status).toBe('ON_TRIP');

    // 30 points, 10 s / 100 m apart (36 km/h), inside the trip window, plus one point before it
    const points = straightTrack(base - 19 * MIN, 30, 10, 100);
    const before = straightTrack(base - 25 * MIN, 1)[0];
    const gps = await api().post('/api/gps/positions/batch').set('X-API-Key', unit.apiKey).send({ points: [...points, before] });
    expect(gps.status).toBe(201);
    expect(gps.body.data).toMatchObject({ received: 31, accepted: 31, duplicates: 0, rejected: [] });

    const complete = await api().post(`/api/trips/${trip.id}/complete`).set(bearer(dispatcher)).send({ endedAt: endedAt.toISOString() });
    expect(complete.status).toBe(200);
    const done = complete.body.data;
    expect(done.status).toBe('COMPLETED');
    expect(done.endedAt).toBe(endedAt.toISOString());
    expect(done.durationSeconds).toBe((endedAt.getTime() - startedAt.getTime()) / 1000);
    expect(done.distanceMeters).toBeGreaterThan(0);
    expect(done.distanceMeters).toBeCloseTo(2900, -1);
    expect(done.fareAmount).toBe(computeFare({ ...SETTING_DEFAULTS } as Settings, done.distanceMeters, done.durationSeconds));

    const available = await api().get(`/api/vehicles/${unit.vehicle.id}`).set(bearer(dispatcher));
    expect(available.body.data.status).toBe('AVAILABLE');

    // only the points inside the trip window are linked to the trip
    expect(await prisma.gpsPosition.count({ where: { tripId: trip.id } })).toBe(30);
    expect(await prisma.gpsPosition.count({ where: { vehicleId: unit.vehicle.id, tripId: null } })).toBe(1);

    const history = await api().get(`/api/trips/${trip.id}/status-history`).set(bearer(dispatcher));
    expect(history.status).toBe(200);
    expect(history.body.data.map((h: { newStatus: string }) => h.newStatus)).toEqual(['PENDING', 'ASSIGNED', 'IN_PROGRESS', 'COMPLETED']);
    expect(history.body.data.map((h: { previousStatus: string | null }) => h.previousStatus)).toEqual([null, 'PENDING', 'ASSIGNED', 'IN_PROGRESS']);

    // terminal state
    const again = await api().post(`/api/trips/${trip.id}/complete`).set(bearer(dispatcher)).send({});
    expect(again.status).toBe(422);
    const cancel = await api().post(`/api/trips/${trip.id}/cancel`).set(bearer(dispatcher)).send({ reason: 'Qua muon roi' });
    expect(cancel.status).toBe(422);

    // the vehicle is free again for a new trip
    const next = await createTrip(dispatcher, { vehicleId: unit.vehicle.id, driverId: unit.driver.id });
    expect(next.status).toBe('ASSIGNED');
  });

  it('the assigned driver can start and complete their own trip; end before start -> 400', async () => {
    const unit = await createFleetUnit();
    const driverToken = await tokenFor(unit.driverUser.username);
    const trip = await createTrip(dispatcher, { vehicleId: unit.vehicle.id, driverId: unit.driver.id, requestedAt: new Date(Date.now() - 10 * MIN) });
    const startedAt = new Date(Date.now() - 5 * MIN);
    expect((await api().post(`/api/trips/${trip.id}/start`).set(bearer(driverToken)).send({ startedAt })).status).toBe(200);

    const bad = await api()
      .post(`/api/trips/${trip.id}/complete`)
      .set(bearer(driverToken))
      .send({ endedAt: new Date(startedAt.getTime() - 1000).toISOString() });
    expect(bad.status).toBe(400);

    const res = await api().post(`/api/trips/${trip.id}/complete`).set(bearer(driverToken)).send({});
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('COMPLETED');
    expect(res.body.data.distanceMeters).toBe(0); // no GPS recorded
    expect(res.body.data.fareAmount).toBeGreaterThanOrEqual(12_000);
  });

  it('starting a trip whose vehicle went into maintenance -> 422', async () => {
    const unit = await createFleetUnit();
    const trip = await createTrip(dispatcher, { vehicleId: unit.vehicle.id, driverId: unit.driver.id });
    await prisma.vehicle.update({ where: { id: unit.vehicle.id }, data: { status: 'MAINTENANCE' } });
    const res = await api().post(`/api/trips/${trip.id}/start`).set(bearer(dispatcher)).send({});
    expect(res.status).toBe(422);
  });

  it('only ADMIN can adjust the fare of a completed trip', async () => {
    const unit = await createFleetUnit();
    const trip = await createTrip(dispatcher, { vehicleId: unit.vehicle.id, driverId: unit.driver.id, requestedAt: new Date(Date.now() - 10 * MIN) });
    await api().post(`/api/trips/${trip.id}/start`).set(bearer(dispatcher)).send({ startedAt: new Date(Date.now() - 5 * MIN) });
    await api().post(`/api/trips/${trip.id}/complete`).set(bearer(dispatcher)).send({});
    expect((await api().patch(`/api/trips/${trip.id}`).set(bearer(dispatcher)).send({ fareAmount: 99000 })).status).toBe(403);
    const ok = await api().patch(`/api/trips/${trip.id}`).set(bearer(admin)).send({ fareAmount: 99000 });
    expect(ok.status).toBe(200);
    expect(ok.body.data.fareAmount).toBe(99000);
  });
});
