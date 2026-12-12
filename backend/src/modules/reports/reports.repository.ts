import { Prisma } from '@prisma/client';
import { env } from '../../config/env';
import { prisma } from '../../database/prisma';

const tz = () => env.APP_TIMEZONE;
const n = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));
const unit = (g: 'day' | 'month') => Prisma.raw(g === 'month' ? `'month'` : `'day'`);
const step = (g: 'day' | 'month') => Prisma.raw(g === 'month' ? `'1 month'::interval` : `'1 day'::interval`);

export const reportsRepository = {
  async overview(from: Date, to: Date, signalLostSeconds: number) {
    const [fleet] = await prisma.$queryRaw<Array<Record<string, bigint>>>`
      SELECT
        (SELECT count(*) FROM vehicles WHERE deactivated_at IS NULL) AS "totalVehicles",
        (SELECT count(*) FROM vehicles WHERE deactivated_at IS NULL AND status IN ('AVAILABLE', 'ON_TRIP')) AS "activeVehicles",
        (SELECT count(*) FROM vehicles WHERE deactivated_at IS NULL AND status = 'ON_TRIP') AS "onTripVehicles",
        (SELECT count(*) FROM vehicles WHERE deactivated_at IS NULL AND status = 'MAINTENANCE') AS "maintenanceVehicles",
        (SELECT count(*) FROM vehicles v LEFT JOIN vehicle_last_positions lp ON lp.vehicle_id = v.id
          WHERE v.deactivated_at IS NULL AND v.status IN ('AVAILABLE', 'ON_TRIP')
            AND (lp.recorded_at IS NULL OR lp.recorded_at < now() - make_interval(secs => ${signalLostSeconds}))) AS "disconnectedVehicles",
        (SELECT count(*) FROM drivers WHERE status <> 'INACTIVE') AS "totalDrivers",
        (SELECT count(*) FROM drivers WHERE status = 'ACTIVE') AS "activeDrivers",
        (SELECT count(*) FROM trips WHERE status IN ('ASSIGNED', 'IN_PROGRESS')) AS "activeTrips"`;
    const [trips] = await prisma.$queryRaw<Array<Record<string, unknown>>>`
      SELECT count(*) AS "totalTrips",
             count(*) FILTER (WHERE status = 'COMPLETED') AS "completedTrips",
             count(*) FILTER (WHERE status = 'CANCELLED') AS "cancelledTrips",
             count(*) FILTER (WHERE status = 'IN_PROGRESS') AS "inProgressTrips",
             count(*) FILTER (WHERE status IN ('PENDING', 'ASSIGNED')) AS "waitingTrips",
             COALESCE(sum(distance_meters) FILTER (WHERE status = 'COMPLETED'), 0) AS "totalDistanceMeters",
             COALESCE(sum(fare_amount) FILTER (WHERE status = 'COMPLETED'), 0) AS "totalRevenue",
             COALESCE(sum(duration_seconds) FILTER (WHERE status = 'COMPLETED'), 0) AS "totalDurationSeconds"
      FROM trips WHERE requested_at >= ${from} AND requested_at <= ${to}`;
    return {
      ...Object.fromEntries(Object.entries(fleet).map(([k, v]) => [k, n(v)])),
      ...Object.fromEntries(Object.entries(trips).map(([k, v]) => [k, n(v)])),
    } as Record<string, number>;
  },

  async tripSeries(from: Date, to: Date, g: 'day' | 'month') {
    const rows = await prisma.$queryRaw<Array<Record<string, unknown>>>`
      WITH periods AS (
        SELECT generate_series(date_trunc(${unit(g)}, ${from}::timestamptz AT TIME ZONE ${tz()}),
                               date_trunc(${unit(g)}, ${to}::timestamptz AT TIME ZONE ${tz()}), ${step(g)}) AS period
      ), agg AS (
        SELECT date_trunc(${unit(g)}, requested_at AT TIME ZONE ${tz()}) AS period,
               count(*) AS total,
               count(*) FILTER (WHERE status = 'COMPLETED') AS completed,
               count(*) FILTER (WHERE status = 'CANCELLED') AS cancelled
        FROM trips WHERE requested_at >= ${from} AND requested_at <= ${to}
        GROUP BY 1
      )
      SELECT to_char(p.period, ${g === 'month' ? 'YYYY-MM' : 'YYYY-MM-DD'}) AS period,
             COALESCE(a.total, 0) AS total, COALESCE(a.completed, 0) AS completed, COALESCE(a.cancelled, 0) AS cancelled
      FROM periods p LEFT JOIN agg a ON a.period = p.period ORDER BY p.period`;
    return rows.map((r) => ({ period: r.period as string, total: n(r.total), completed: n(r.completed), cancelled: n(r.cancelled) }));
  },

  async statusBreakdown(from: Date, to: Date) {
    const rows = await prisma.$queryRaw<Array<{ status: string; count: bigint }>>`
      SELECT status::text AS status, count(*) AS count FROM trips
      WHERE requested_at >= ${from} AND requested_at <= ${to} GROUP BY status ORDER BY status`;
    return rows.map((r) => ({ status: r.status, count: n(r.count) }));
  },

  async revenueSeries(from: Date, to: Date, g: 'day' | 'month') {
    const rows = await prisma.$queryRaw<Array<Record<string, unknown>>>`
      WITH periods AS (
        SELECT generate_series(date_trunc(${unit(g)}, ${from}::timestamptz AT TIME ZONE ${tz()}),
                               date_trunc(${unit(g)}, ${to}::timestamptz AT TIME ZONE ${tz()}), ${step(g)}) AS period
      ), agg AS (
        SELECT date_trunc(${unit(g)}, ended_at AT TIME ZONE ${tz()}) AS period,
               sum(fare_amount) AS revenue, count(*) AS trips, sum(distance_meters) AS distance
        FROM trips WHERE status = 'COMPLETED' AND ended_at >= ${from} AND ended_at <= ${to}
        GROUP BY 1
      )
      SELECT to_char(p.period, ${g === 'month' ? 'YYYY-MM' : 'YYYY-MM-DD'}) AS period,
             COALESCE(a.revenue, 0) AS revenue, COALESCE(a.trips, 0) AS trips, COALESCE(a.distance, 0) AS distance
      FROM periods p LEFT JOIN agg a ON a.period = p.period ORDER BY p.period`;
    return rows.map((r) => ({ period: r.period as string, revenue: n(r.revenue), trips: n(r.trips), distanceMeters: n(r.distance) }));
  },

  async byVehicle(from: Date, to: Date) {
    const rows = await prisma.$queryRaw<Array<Record<string, unknown>>>`
      SELECT v.id AS "vehicleId", v.vehicle_code AS "vehicleCode", v.license_plate AS "licensePlate", v.status::text AS status,
             count(t.id) AS trips,
             count(t.id) FILTER (WHERE t.status = 'COMPLETED') AS "completedTrips",
             COALESCE(sum(t.distance_meters) FILTER (WHERE t.status = 'COMPLETED'), 0) AS "distanceMeters",
             COALESCE(sum(t.fare_amount) FILTER (WHERE t.status = 'COMPLETED'), 0) AS revenue,
             COALESCE(sum(EXTRACT(EPOCH FROM (LEAST(COALESCE(t.ended_at, now()), ${to}::timestamptz)
                                             - GREATEST(t.started_at, ${from}::timestamptz))))
                      FILTER (WHERE t.started_at IS NOT NULL AND t.status IN ('COMPLETED', 'IN_PROGRESS')), 0) AS "onTripSeconds"
      FROM vehicles v
      LEFT JOIN trips t ON t.vehicle_id = v.id
        AND COALESCE(t.started_at, t.requested_at) <= ${to}
        AND COALESCE(t.ended_at, t.cancelled_at, now()) >= ${from}
      WHERE v.deactivated_at IS NULL
      GROUP BY v.id ORDER BY "distanceMeters" DESC, v.vehicle_code`;
    const rangeSeconds = Math.max(1, (to.getTime() - from.getTime()) / 1000);
    return rows.map((r) => ({
      vehicleId: r.vehicleId as string,
      vehicleCode: r.vehicleCode as string,
      licensePlate: r.licensePlate as string,
      status: r.status as string,
      trips: n(r.trips),
      completedTrips: n(r.completedTrips),
      distanceMeters: Math.round(n(r.distanceMeters)),
      revenue: n(r.revenue),
      onTripSeconds: Math.max(0, Math.round(n(r.onTripSeconds))),
      utilizationPercent: Math.min(100, Math.round((Math.max(0, n(r.onTripSeconds)) / rangeSeconds) * 10000) / 100),
    }));
  },

  async byDriver(from: Date, to: Date) {
    const rows = await prisma.$queryRaw<Array<Record<string, unknown>>>`
      SELECT d.id AS "driverId", d.driver_code AS "driverCode", d.full_name AS "fullName", d.status::text AS status,
             count(t.id) AS trips,
             count(t.id) FILTER (WHERE t.status = 'COMPLETED') AS "completedTrips",
             count(t.id) FILTER (WHERE t.status = 'CANCELLED') AS "cancelledTrips",
             COALESCE(sum(t.distance_meters) FILTER (WHERE t.status = 'COMPLETED'), 0) AS "distanceMeters",
             COALESCE(sum(t.duration_seconds) FILTER (WHERE t.status = 'COMPLETED'), 0) AS "durationSeconds",
             COALESCE(sum(t.fare_amount) FILTER (WHERE t.status = 'COMPLETED'), 0) AS revenue
      FROM drivers d
      LEFT JOIN trips t ON t.driver_id = d.id AND t.requested_at >= ${from} AND t.requested_at <= ${to}
      GROUP BY d.id ORDER BY "completedTrips" DESC, d.driver_code`;
    return rows.map((r) => ({
      driverId: r.driverId as string,
      driverCode: r.driverCode as string,
      fullName: r.fullName as string,
      status: r.status as string,
      trips: n(r.trips),
      completedTrips: n(r.completedTrips),
      cancelledTrips: n(r.cancelledTrips),
      distanceMeters: Math.round(n(r.distanceMeters)),
      durationSeconds: n(r.durationSeconds),
      revenue: n(r.revenue),
    }));
  },

  /** Trip rows for CSV export (bounded). */
  tripsForExport(from: Date, to: Date) {
    return prisma.$queryRaw<Array<Record<string, unknown>>>`
      SELECT t.trip_code AS "tripCode", t.status::text AS status, v.license_plate AS "licensePlate",
             d.driver_code AS "driverCode", d.full_name AS "driverName", t.customer_name AS "customerName",
             t.pickup_address AS "pickupAddress", t.dropoff_address AS "dropoffAddress",
             to_char(t.requested_at AT TIME ZONE ${tz()}, 'YYYY-MM-DD HH24:MI:SS') AS "requestedAt",
             to_char(t.started_at AT TIME ZONE ${tz()}, 'YYYY-MM-DD HH24:MI:SS') AS "startedAt",
             to_char(t.ended_at AT TIME ZONE ${tz()}, 'YYYY-MM-DD HH24:MI:SS') AS "endedAt",
             round((t.distance_meters / 1000.0)::numeric, 2) AS "distanceKm",
             round((t.duration_seconds / 60.0)::numeric, 1) AS "durationMinutes",
             t.fare_amount AS "fareAmount", t.cancel_reason AS "cancelReason"
      FROM trips t LEFT JOIN vehicles v ON v.id = t.vehicle_id LEFT JOIN drivers d ON d.id = t.driver_id
      WHERE t.requested_at >= ${from} AND t.requested_at <= ${to}
      ORDER BY t.requested_at LIMIT 100000`;
  },
};
