import { Prisma } from '@prisma/client';
import { prisma } from '../../database/prisma';

export interface TrackingRow {
  vehicleId: string;
  vehicleCode: string;
  licensePlate: string;
  brand: string;
  model: string;
  vehicleStatus: string;
  gpsPositionId: string | null;
  lat: number | null;
  lng: number | null;
  speedKmh: number | null;
  heading: number | null;
  accuracy: number | null;
  recordedAt: Date | null;
  receivedAt: Date | null;
  driverId: string | null;
  driverCode: string | null;
  driverName: string | null;
  driverPhone: string | null;
  tripId: string | null;
  tripCode: string | null;
  tripStatus: string | null;
  tripStartedAt: Date | null;
  pickupAddress: string | null;
  dropoffAddress: string | null;
  deviceCode: string | null;
  deviceLastSeenAt: Date | null;
}

export interface TrackingFilter {
  vehicleId?: string;
  status?: string;
  search?: string;
  bbox?: [number, number, number, number];
}

const QUERY = Prisma.sql`
  SELECT v.id AS "vehicleId", v.vehicle_code AS "vehicleCode", v.license_plate AS "licensePlate",
         v.brand, v.model, v.status::text AS "vehicleStatus",
         lp.gps_position_id::text AS "gpsPositionId",
         ST_Y(lp.location::geometry) AS lat, ST_X(lp.location::geometry) AS lng,
         lp.speed_kmh AS "speedKmh", lp.heading, lp.accuracy, lp.recorded_at AS "recordedAt", lp.received_at AS "receivedAt",
         d.id AS "driverId", d.driver_code AS "driverCode", d.full_name AS "driverName", d.phone AS "driverPhone",
         t.id AS "tripId", t.trip_code AS "tripCode", t.status::text AS "tripStatus", t.started_at AS "tripStartedAt",
         t.pickup_address AS "pickupAddress", t.dropoff_address AS "dropoffAddress",
         gd.device_code AS "deviceCode", gd.last_seen_at AS "deviceLastSeenAt"
  FROM vehicles v
  LEFT JOIN vehicle_last_positions lp ON lp.vehicle_id = v.id
  LEFT JOIN LATERAL (
    SELECT id, trip_code, status, started_at, driver_id, pickup_address, dropoff_address
    FROM trips WHERE vehicle_id = v.id AND status IN ('ASSIGNED', 'IN_PROGRESS')
    ORDER BY (status = 'IN_PROGRESS') DESC LIMIT 1
  ) t ON TRUE
  LEFT JOIN vehicle_assignments va ON va.vehicle_id = v.id AND va.unassigned_at IS NULL
  LEFT JOIN drivers d ON d.id = COALESCE(t.driver_id, va.driver_id)
  LEFT JOIN gps_devices gd ON gd.vehicle_id = v.id`;

export const trackingRepository = {
  list(f: TrackingFilter) {
    const c: Prisma.Sql[] = [Prisma.sql`v.deactivated_at IS NULL`];
    if (f.vehicleId) c.push(Prisma.sql`v.id = ${f.vehicleId}::uuid`);
    if (f.status) c.push(Prisma.sql`v.status::text = ${f.status}`);
    if (f.search) {
      const like = `%${f.search.replace(/[\\%_]/g, (m) => '\\' + m)}%`;
      c.push(Prisma.sql`(v.license_plate ILIKE ${like} OR v.vehicle_code ILIKE ${like} OR d.full_name ILIKE ${like} OR d.driver_code ILIKE ${like})`);
    }
    if (f.bbox) {
      const [minLng, minLat, maxLng, maxLat] = f.bbox;
      // Uses the GiST index on vehicle_last_positions.location
      c.push(Prisma.sql`lp.location && ST_MakeEnvelope(${minLng}, ${minLat}, ${maxLng}, ${maxLat}, 4326)::geography`);
    }
    return prisma.$queryRaw<TrackingRow[]>`${QUERY} WHERE ${Prisma.join(c, ' AND ')} ORDER BY v.vehicle_code`;
  },

  /** Recent trail of a vehicle (last N minutes), for the "follow one vehicle" view. */
  trail(vehicleId: string, since: Date, limit = 2000) {
    return prisma.$queryRaw<Array<{ lat: number; lng: number; speedKmh: number | null; heading: number | null; recordedAt: Date }>>`
      SELECT ST_Y(location::geometry) AS lat, ST_X(location::geometry) AS lng, speed_kmh AS "speedKmh", heading,
             recorded_at AS "recordedAt"
      FROM gps_positions WHERE vehicle_id = ${vehicleId}::uuid AND recorded_at >= ${since}
      ORDER BY recorded_at DESC LIMIT ${limit}`;
  },
};
