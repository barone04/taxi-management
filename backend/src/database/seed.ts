/* eslint-disable no-console */
/**
 * Database seed (test / demo data, Ho Chi Minh City).
 *
 *   npm run seed            (compiled, inside the backend container)
 *   npm run seed:dev        (ts, local)
 *   add `-- --reset` or SEED_RESET=true to wipe business data first
 *
 * Creates: 3 roles (migration), 1 admin, 3 dispatchers, 20 drivers (+ accounts),
 * 20 vehicles, 20 GPS devices, 200 trips and >= 50 000 GPS points.
 * Passwords come from SEED_DEFAULT_PASSWORD; device API keys are random and
 * never printed (use "Cấp lại API key" in the UI or the simulator).
 */
import 'dotenv/config';
import bcrypt from 'bcryptjs';
import { prisma } from './prisma';
import { gpsRepository, type InsertGpsRow } from '../modules/gps/gps.repository';
import { processJourney } from '../services/journey-processing.service';
import { computeFare, getSettings, journeyConfigFrom } from '../services/settings.service';
import { generateDeviceApiKey } from '../utils/crypto';
import { haversineMeters } from '../utils/geo';
import { createRng, roadPath, simulateDrive, type SimPoint } from './route-generator';
import {
  CANCEL_REASONS,
  COLORS,
  CUSTOMER_NAMES,
  FIRST_NAMES,
  HCMC_PLACES,
  LAST_NAMES,
  MIDDLE_NAMES,
  VEHICLE_MODELS,
} from './seed-data';

const TZ_OFFSET_MS = 7 * 3600_000; // Asia/Ho_Chi_Minh (no DST)
const N_DRIVERS = 20;
const N_VEHICLES = 20;

function yymmddLocal(d: Date) {
  return new Date(d.getTime() + TZ_OFFSET_MS).toISOString().slice(2, 10).replace(/-/g, '');
}

async function reset() {
  console.log('• Xóa dữ liệu nghiệp vụ cũ...');
  await prisma.$executeRawUnsafe(`
    TRUNCATE gps_positions, vehicle_last_positions, trip_status_histories, trips, vehicle_assignments,
             gps_devices, drivers, refresh_tokens, audit_logs, users, vehicles RESTART IDENTITY CASCADE`);
  await prisma.$executeRawUnsafe(`ALTER SEQUENCE trip_code_seq RESTART WITH 1`);
}

async function main() {
  const password = process.env.SEED_DEFAULT_PASSWORD;
  if (!password || password.length < 8) throw new Error('SEED_DEFAULT_PASSWORD (>= 8 ký tự) là bắt buộc');
  const tripTarget = Number(process.env.SEED_TRIPS ?? 200);
  const minGps = Number(process.env.SEED_MIN_GPS_POINTS ?? 50_000);
  const wantReset = process.argv.includes('--reset') || process.env.SEED_RESET === 'true';

  const existing = await prisma.user.count();
  if (existing > 0 && !wantReset) {
    console.log('Database đã có dữ liệu. Dùng `--reset` (hoặc SEED_RESET=true) để seed lại.');
    return;
  }
  if (existing > 0) await reset();

  const rng = createRng(20261212);
  const settings = await getSettings(true);
  const cfg = journeyConfigFrom(settings);
  const hash = await bcrypt.hash(password, 10);
  const roles = Object.fromEntries((await prisma.role.findMany()).map((r) => [r.name, r.id]));
  const now = Date.now();

  // ------------------------------------------------------------ users
  console.log('• Tạo tài khoản...');
  const admin = await prisma.user.create({
    data: { username: 'admin', email: 'admin@taxi.local', fullName: 'Quản trị hệ thống', passwordHash: hash, roleId: roles.ADMIN },
  });
  const dispatchers = [];
  for (let i = 1; i <= 3; i++) {
    dispatchers.push(
      await prisma.user.create({
        data: {
          username: `dispatcher0${i}`,
          email: `dispatcher0${i}@taxi.local`,
          fullName: `Điều hành viên ${i}`,
          passwordHash: hash,
          roleId: roles.DISPATCHER,
        },
      }),
    );
  }

  // ------------------------------------------------------------ drivers
  console.log('• Tạo 20 tài xế...');
  const drivers: Awaited<ReturnType<typeof prisma.driver.create>>[] = [];
  for (let i = 1; i <= N_DRIVERS; i++) {
    const code = String(i).padStart(2, '0');
    const fullName = `${rng.pick(LAST_NAMES)} ${rng.pick(MIDDLE_NAMES)} ${FIRST_NAMES[(i - 1) % FIRST_NAMES.length]}`;
    const user = await prisma.user.create({
      data: {
        username: `driver${code}`,
        email: `driver${code}@taxi.local`,
        fullName,
        passwordHash: hash,
        roleId: roles.DRIVER,
      },
    });
    const expiry = new Date(now + rng.int(i === 7 ? -20 : 25, 1500) * 86_400_000);
    drivers.push(
      await prisma.driver.create({
        data: {
          userId: user.id,
          driverCode: `TX${String(i).padStart(3, '0')}`,
          fullName,
          phone: `09${String(10000000 + i * 1234567).slice(0, 8)}`,
          email: `driver${code}@taxi.local`,
          licenseNumber: `79${String(1000000000 + i * 7919).slice(0, 10)}`,
          licenseExpiryDate: new Date(expiry.toISOString().slice(0, 10)),
          status: i === 20 ? 'ON_LEAVE' : 'ACTIVE',
        },
      }),
    );
  }

  // ------------------------------------------------------------ vehicles + devices
  console.log('• Tạo 20 phương tiện và 20 thiết bị GPS...');
  const vehicles: Awaited<ReturnType<typeof prisma.vehicle.create>>[] = [];
  for (let i = 1; i <= N_VEHICLES; i++) {
    const m = VEHICLE_MODELS[(i - 1) % VEHICLE_MODELS.length];
    const v = await prisma.vehicle.create({
      data: {
        vehicleCode: `XE${String(i).padStart(3, '0')}`,
        licensePlate: `51${i % 3 === 0 ? 'G' : 'A'}-${String(100 + i * 37).padStart(3, '0')}.${String(10 + ((i * 13) % 89)).padStart(2, '0')}`,
        brand: m.brand,
        model: m.model,
        seatCapacity: m.seats,
        manufactureYear: rng.int(2018, 2025),
        color: rng.pick(COLORS),
        status: i === 18 ? 'MAINTENANCE' : 'AVAILABLE',
      },
    });
    vehicles.push(v);
    const key = generateDeviceApiKey();
    await prisma.gpsDevice.create({
      data: {
        vehicleId: v.id,
        deviceCode: `GPS-${String(i).padStart(4, '0')}`,
        imei: `86${String(1000000000000 + i * 104729).slice(0, 13)}`,
        apiKeyHash: key.hash,
        apiKeyPrefix: key.prefix,
      },
    });
  }

  // ------------------------------------------------------------ assignments (with some history)
  const assignStart = new Date(now - 45 * 86_400_000);
  for (let i = 0; i < N_VEHICLES; i++) {
    if (i < 4) {
      // previous assignment swapped between vehicles 0..3 to demonstrate history
      const prev = drivers[(i + 1) % 4];
      await prisma.vehicleAssignment.create({
        data: {
          vehicleId: vehicles[i].id,
          driverId: prev.id,
          assignedAt: assignStart,
          unassignedAt: new Date(now - 40 * 86_400_000),
          assignedBy: admin.id,
          note: 'Phân công ban đầu',
        },
      });
    }
    if (i === 19) continue; // driver 20 is on leave, vehicle 20 without driver
    await prisma.vehicleAssignment.create({
      data: {
        vehicleId: vehicles[i].id,
        driverId: drivers[i].id,
        assignedAt: i < 4 ? new Date(now - 40 * 86_400_000) : assignStart,
        assignedBy: admin.id,
      },
    });
  }

  // ------------------------------------------------------------ trips + GPS
  console.log(`• Sinh ${tripTarget} chuyến xe và dữ liệu GPS...`);
  const historicalVehicles = vehicles.map((v, i) => ({ v, d: drivers[i], i }));
  const busy = new Map<number, Array<[number, number]>>(); // vehicle -> occupied time ranges
  const nHistorical = tripTarget - 12; // keep some PENDING / ASSIGNED trips for the UI
  const perVehicle = Math.ceil(nHistorical / N_VEHICLES);
  const windowStart = now - 30 * 86_400_000;
  const windowEnd = now - 2 * 3600_000;

  type TripPlan = {
    vehicleIdx: number;
    tripCode: string;
    status: 'COMPLETED' | 'CANCELLED';
    pickup: (typeof HCMC_PLACES)[number];
    dropoff: (typeof HCMC_PLACES)[number];
    requestedAt: Date;
    assignedAt: Date;
    startedAt: Date | null;
    endedAt: Date | null;
    cancelledAt: Date | null;
    cancelReason: string | null;
    customerName: string | null;
    customerPhone: string | null;
    distanceMeters: number | null;
    durationSeconds: number | null;
    fare: number | null;
    cancelledFrom: 'ASSIGNED' | 'IN_PROGRESS' | null;
  };
  const plans: TripPlan[] = [];
  const gpsRows: InsertGpsRow[] = [];
  const tripGps = new Map<number, number[]>(); // plan index -> gpsRows indexes
  let seq = 0;

  const pushPoints = (vehicleIdx: number, pts: SimPoint[], planIdx: number | null) => {
    const vehicle = vehicles[vehicleIdx];
    for (const p of pts) {
      if (planIdx !== null) {
        const arr = tripGps.get(planIdx) ?? [];
        arr.push(gpsRows.length);
        tripGps.set(planIdx, arr);
      }
      gpsRows.push({
        deviceId: null,
        vehicleId: vehicle.id,
        tripId: null,
        lat: p.lat,
        lng: p.lng,
        speedKmh: p.speedKmh,
        heading: p.heading,
        altitude: p.altitude,
        accuracy: p.accuracy,
        source: 'DEVICE',
        recordedAt: p.recordedAt,
      });
    }
  };

  for (const { i: vi } of historicalVehicles) {
    if (plans.length >= nHistorical) break;
    const count = Math.min(perVehicle, nHistorical - plans.length);
    // sorted, non-overlapping start times for this vehicle
    const slot = (windowEnd - windowStart) / count;
    let lastPlace = rng.pick(HCMC_PLACES);
    for (let k = 0; k < count; k++) {
      const requestedAt = new Date(windowStart + slot * k + rng.between(0.05, 0.5) * slot);
      const pickup = rng.pick(HCMC_PLACES.filter((p) => p !== lastPlace));
      let dropoff = rng.pick(HCMC_PLACES);
      while (dropoff === pickup || haversineMeters(pickup, dropoff) < 1500) dropoff = rng.pick(HCMC_PLACES);
      const assignedAt = new Date(requestedAt.getTime() + rng.int(30, 180) * 1000);
      seq++;
      const plan: TripPlan = {
        vehicleIdx: vi,
        tripCode: `TR${yymmddLocal(requestedAt)}-${String(seq).padStart(6, '0')}`,
        status: 'COMPLETED',
        pickup,
        dropoff,
        requestedAt,
        assignedAt,
        startedAt: null,
        endedAt: null,
        cancelledAt: null,
        cancelReason: null,
        customerName: rng.chance(0.8) ? rng.pick(CUSTOMER_NAMES) : null,
        customerPhone: rng.chance(0.8) ? `09${rng.int(10000000, 99999999)}` : null,
        distanceMeters: null,
        durationSeconds: null,
        fare: null,
        cancelledFrom: null,
      };
      const planIdx = plans.length;
      plans.push(plan);

      // approach (empty cruise) from previous place to pickup -> GPS not linked to any trip
      const approachStart = new Date(assignedAt.getTime() + 5000);
      const approach = simulateDrive(roadPath(lastPlace, pickup, rng), approachStart, rng, { longStopChance: 0, gapChance: 0.05 });
      pushPoints(vi, approach.points, null);
      const occupied = busy.get(vi) ?? [];
      busy.set(vi, occupied);
      occupied.push([approachStart.getTime(), approach.end.getTime() + 3 * 3600_000]);

      const r = rng.next();
      if (r < 0.04) {
        // cancelled before start
        plan.status = 'CANCELLED';
        plan.cancelledFrom = 'ASSIGNED';
        plan.cancelledAt = new Date(approach.end.getTime() + 60_000);
        plan.cancelReason = rng.pick(CANCEL_REASONS);
        lastPlace = pickup;
        continue;
      }
      const startedAt = new Date(approach.end.getTime() + rng.int(30, 240) * 1000);
      const drive = simulateDrive(roadPath(pickup, dropoff, rng), startedAt, rng, { gapChance: 0.15, longStopChance: 0.3 });
      if (r < 0.07) {
        // cancelled during the trip: keep only part of the GPS track
        const cut = Math.floor(drive.points.length * rng.between(0.2, 0.5));
        const pts = drive.points.slice(0, cut);
        pushPoints(vi, pts, planIdx);
        plan.status = 'CANCELLED';
        plan.cancelledFrom = 'IN_PROGRESS';
        plan.startedAt = startedAt;
        plan.endedAt = plan.cancelledAt = new Date((pts.at(-1)?.recordedAt ?? startedAt).getTime() + 5000);
        plan.cancelReason = rng.pick(CANCEL_REASONS);
        lastPlace = pickup;
        continue;
      }
      pushPoints(vi, drive.points, planIdx);
      plan.startedAt = drive.points[0]?.recordedAt ?? startedAt;
      plan.endedAt = drive.points.at(-1)?.recordedAt ?? drive.end;
      lastPlace = dropoff;
    }
  }

  // top-up with extra idle cruising (not linked to trips) until the minimum GPS volume is reached
  let topUp = 0;
  while (gpsRows.length < minGps && topUp < 2000) {
    const vi = topUp % (N_VEHICLES - 1);
    const day = Math.floor(rng.between(0, 29));
    const start = new Date(windowStart + day * 86_400_000 + rng.between(0.05, 0.15) * 86_400_000); // early morning (local)
    const a = rng.pick(HCMC_PLACES);
    const b = rng.pick(HCMC_PLACES.filter((p) => p !== a));
    const drive = simulateDrive(roadPath(a, b, rng), start, rng, { longStopChance: 0.1 });
    topUp++;
    const ranges = busy.get(vi) ?? [];
    const s0 = start.getTime() - 600_000;
    const s1 = drive.end.getTime() + 600_000;
    if (s1 > windowEnd || ranges.some(([x, y]) => s0 < y && s1 > x)) continue;
    ranges.push([s0, s1]);
    busy.set(vi, ranges);
    pushPoints(vi, drive.points, null);
  }

  // compute trip statistics with the same Journey Processing Service used by the API
  for (const [idx, plan] of plans.entries()) {
    if (plan.status !== 'COMPLETED' || !plan.startedAt || !plan.endedAt) continue;
    const pts = (tripGps.get(idx) ?? []).map((gi, k) => ({
      id: String(k),
      lat: gpsRows[gi].lat,
      lng: gpsRows[gi].lng,
      speedKmh: gpsRows[gi].speedKmh,
      heading: gpsRows[gi].heading,
      accuracy: gpsRows[gi].accuracy,
      altitude: gpsRows[gi].altitude,
      recordedAt: gpsRows[gi].recordedAt,
    }));
    const j = processJourney(pts, cfg, { maxPoints: 2 });
    plan.distanceMeters = j.summary.totalDistanceMeters;
    plan.durationSeconds = Math.round((plan.endedAt.getTime() - plan.startedAt.getTime()) / 1000);
    plan.fare = computeFare(settings, plan.distanceMeters, plan.durationSeconds);
  }

  // insert trips
  const dispatcherIds = dispatchers.map((d) => d.id);
  const tripIds: string[] = [];
  for (const plan of plans) {
    const v = vehicles[plan.vehicleIdx];
    const d = historicalVehicles[plan.vehicleIdx].d;
    const createdBy = rng.pick(dispatcherIds);
    const trip = await prisma.trip.create({
      data: {
        tripCode: plan.tripCode,
        vehicleId: v.id,
        driverId: d.id,
        customerName: plan.customerName,
        customerPhone: plan.customerPhone,
        pickupAddress: plan.pickup.name,
        dropoffAddress: plan.dropoff.name,
        requestedAt: plan.requestedAt,
        assignedAt: plan.assignedAt,
        startedAt: plan.startedAt,
        endedAt: plan.endedAt,
        cancelledAt: plan.cancelledAt,
        cancelReason: plan.cancelReason,
        distanceMeters: plan.distanceMeters,
        durationSeconds: plan.durationSeconds,
        fareAmount: plan.fare,
        status: plan.status,
        createdBy,
        createdAt: plan.requestedAt,
        statusHistories: {
          create: [
            { previousStatus: null, newStatus: 'PENDING', changedBy: createdBy, changedAt: plan.requestedAt },
            { previousStatus: 'PENDING', newStatus: 'ASSIGNED', changedBy: createdBy, changedAt: plan.assignedAt },
            ...(plan.startedAt
              ? [{ previousStatus: 'ASSIGNED' as const, newStatus: 'IN_PROGRESS' as const, changedBy: d.userId, changedAt: plan.startedAt }]
              : []),
            ...(plan.status === 'COMPLETED'
              ? [{ previousStatus: 'IN_PROGRESS' as const, newStatus: 'COMPLETED' as const, changedBy: d.userId, changedAt: plan.endedAt! }]
              : [
                  {
                    previousStatus: plan.cancelledFrom!,
                    newStatus: 'CANCELLED' as const,
                    changedBy: createdBy,
                    changedAt: plan.cancelledAt!,
                    reason: plan.cancelReason,
                  },
                ]),
          ],
        },
      },
    });
    tripIds.push(trip.id);
  }
  await prisma.$executeRaw`
    UPDATE trips t SET pickup_location = ST_SetSRID(ST_MakePoint(u.plng, u.plat), 4326)::geography,
                       dropoff_location = ST_SetSRID(ST_MakePoint(u.dlng, u.dlat), 4326)::geography
    FROM unnest(${tripIds}::uuid[], ${plans.map((p) => p.pickup.lat)}::float8[], ${plans.map((p) => p.pickup.lng)}::float8[],
                ${plans.map((p) => p.dropoff.lat)}::float8[], ${plans.map((p) => p.dropoff.lng)}::float8[])
         AS u(id, plat, plng, dlat, dlng)
    WHERE t.id = u.id`;

  // link GPS rows to trips and attach device ids
  const deviceByVehicle = new Map((await prisma.gpsDevice.findMany()).map((d) => [d.vehicleId!, d.id]));
  for (const [idx, rows] of tripGps) for (const gi of rows) gpsRows[gi].tripId = tripIds[idx];
  for (const r of gpsRows) r.deviceId = deviceByVehicle.get(r.vehicleId) ?? null;

  console.log(`• Ghi ${gpsRows.length.toLocaleString('vi-VN')} điểm GPS vào PostgreSQL...`);
  let inserted = 0;
  for (let i = 0; i < gpsRows.length; i += 5000) {
    inserted += (await gpsRepository.insertMany(prisma, gpsRows.slice(i, i + 5000))).length;
  }

  // ------------------------------------------------------------ open trips (PENDING / ASSIGNED)
  const freeVehicles = [5, 6, 7, 8, 9];
  for (let k = 0; k < 12; k++) {
    seq++;
    const pickup = rng.pick(HCMC_PLACES);
    const dropoff = rng.pick(HCMC_PLACES.filter((p) => p !== pickup));
    const requestedAt = new Date(now - rng.int(5, 90) * 60_000);
    const assign = k < freeVehicles.length;
    const vi = freeVehicles[k];
    const createdBy = rng.pick(dispatcherIds);
    const t = await prisma.trip.create({
      data: {
        tripCode: `TR${yymmddLocal(requestedAt)}-${String(seq).padStart(6, '0')}`,
        vehicleId: assign ? vehicles[vi].id : null,
        driverId: assign ? drivers[vi].id : null,
        customerName: rng.pick(CUSTOMER_NAMES),
        customerPhone: `09${rng.int(10000000, 99999999)}`,
        pickupAddress: pickup.name,
        dropoffAddress: dropoff.name,
        requestedAt,
        assignedAt: assign ? new Date(requestedAt.getTime() + 60_000) : null,
        status: assign ? 'ASSIGNED' : 'PENDING',
        createdBy,
        createdAt: requestedAt,
        statusHistories: {
          create: [
            { previousStatus: null, newStatus: 'PENDING', changedBy: createdBy, changedAt: requestedAt },
            ...(assign
              ? [{ previousStatus: 'PENDING' as const, newStatus: 'ASSIGNED' as const, changedBy: createdBy, changedAt: new Date(requestedAt.getTime() + 60_000) }]
              : []),
          ],
        },
      },
    });
    await prisma.$executeRaw`UPDATE trips SET pickup_location = ST_SetSRID(ST_MakePoint(${pickup.lng}, ${pickup.lat}), 4326)::geography,
      dropoff_location = ST_SetSRID(ST_MakePoint(${dropoff.lng}, ${dropoff.lat}), 4326)::geography WHERE id = ${t.id}::uuid`;
  }
  await prisma.$executeRaw`SELECT setval('trip_code_seq', ${seq + 1})`;

  // ------------------------------------------------------------ latest position per vehicle
  await prisma.$executeRawUnsafe(`
    INSERT INTO vehicle_last_positions (vehicle_id, gps_position_id, device_id, trip_id, location, speed_kmh, heading, accuracy, recorded_at, received_at)
    SELECT DISTINCT ON (vehicle_id) vehicle_id, id, device_id, trip_id, location, speed_kmh, heading, accuracy, recorded_at, received_at
    FROM gps_positions ORDER BY vehicle_id, recorded_at DESC
    ON CONFLICT (vehicle_id) DO NOTHING`);
  await prisma.$executeRawUnsafe(`
    UPDATE gps_devices d SET last_seen_at = lp.recorded_at FROM vehicle_last_positions lp WHERE lp.vehicle_id = d.vehicle_id`);
  await prisma.auditLog.create({
    data: { userId: admin.id, action: 'SEED', entityType: 'system', newValue: { trips: plans.length + 12, gpsPoints: inserted } },
  });

  const [counts] = await prisma.$queryRaw<Array<Record<string, bigint>>>`
    SELECT (SELECT count(*) FROM roles) roles, (SELECT count(*) FROM users) users, (SELECT count(*) FROM drivers) drivers,
           (SELECT count(*) FROM vehicles) vehicles, (SELECT count(*) FROM gps_devices) devices,
           (SELECT count(*) FROM trips) trips, (SELECT count(*) FROM gps_positions) gps_points`;
  console.log('✔ Seed hoàn tất:', Object.fromEntries(Object.entries(counts).map(([k, v]) => [k, Number(v)])));
  console.log('  Tài khoản: admin / dispatcher01..03 / driver01..20 (mật khẩu = SEED_DEFAULT_PASSWORD)');
}

main()
  .catch((err) => {
    console.error('Seed thất bại:', err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
