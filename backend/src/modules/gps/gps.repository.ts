import { prisma, type Db } from '../../database/prisma';
import type { RawGpsPoint } from '../../services/journey-processing.service';

export interface InsertGpsRow {
  deviceId: string | null;
  vehicleId: string;
  tripId: string | null;
  lat: number;
  lng: number;
  speedKmh: number | null;
  heading: number | null;
  altitude: number | null;
  accuracy: number | null;
  source: 'DEVICE' | 'DRIVER_APP';
  recordedAt: Date;
}

export interface InsertedGpsRow {
  id: string;
  recordedAt: Date;
  receivedAt: Date;
  tripId: string | null;
}

export interface CandidateTrip {
  id: string;
  status: string;
  startedAt: Date;
  endedAt: Date | null;
}

/** Hard cap on raw points loaded for one journey request (protects memory). */
export const MAX_JOURNEY_POINTS = 200_000;

export const gpsRepository = {
  /**
   * Bulk insert using UNNEST (one round trip). Duplicate (vehicle_id, recorded_at)
   * rows are silently skipped; only the rows actually inserted are returned.
   */
  async insertMany(db: Db, rows: InsertGpsRow[]): Promise<InsertedGpsRow[]> {
    if (!rows.length) return [];
    const col = <K extends keyof InsertGpsRow>(k: K) => rows.map((r) => r[k]);
    return db.$queryRaw<InsertedGpsRow[]>`
      INSERT INTO gps_positions (device_id, vehicle_id, trip_id, location, speed_kmh, heading, altitude, accuracy, source, recorded_at)
      SELECT u.device_id, u.vehicle_id, u.trip_id,
             ST_SetSRID(ST_MakePoint(u.lng, u.lat), 4326)::geography,
             u.speed_kmh, u.heading, u.altitude, u.accuracy, u.source::gps_source, u.recorded_at
      FROM unnest(
        ${col('deviceId')}::text[]::uuid[], ${col('vehicleId')}::text[]::uuid[], ${col('tripId')}::text[]::uuid[],
        ${col('lat')}::float8[], ${col('lng')}::float8[], ${col('speedKmh')}::real[], ${col('heading')}::real[],
        ${col('altitude')}::real[], ${col('accuracy')}::real[], ${col('source')}::text[],
        ${rows.map((r) => r.recordedAt.toISOString())}::timestamptz[]
      ) AS u(device_id, vehicle_id, trip_id, lat, lng, speed_kmh, heading, altitude, accuracy, source, recorded_at)
      ON CONFLICT (vehicle_id, recorded_at) DO NOTHING
      RETURNING id::text AS id, recorded_at AS "recordedAt", received_at AS "receivedAt", trip_id AS "tripId"`;
  },

  /**
   * Upsert the latest position. The WHERE clause guarantees that an older
   * (late / out-of-order) point never overwrites a newer current position.
   * Returns true when the current position changed.
   */
  async upsertLastPosition(db: Db, gpsPositionId: string): Promise<boolean> {
    const n = await db.$executeRaw`
      INSERT INTO vehicle_last_positions AS lp
        (vehicle_id, gps_position_id, device_id, trip_id, location, speed_kmh, heading, accuracy, recorded_at, received_at)
      SELECT vehicle_id, id, device_id, trip_id, location, speed_kmh, heading, accuracy, recorded_at, received_at
      FROM gps_positions WHERE id = ${gpsPositionId}::bigint
      ON CONFLICT (vehicle_id) DO UPDATE SET
        gps_position_id = EXCLUDED.gps_position_id, device_id = EXCLUDED.device_id, trip_id = EXCLUDED.trip_id,
        location = EXCLUDED.location, speed_kmh = EXCLUDED.speed_kmh, heading = EXCLUDED.heading,
        accuracy = EXCLUDED.accuracy, recorded_at = EXCLUDED.recorded_at, received_at = EXCLUDED.received_at
      WHERE lp.recorded_at < EXCLUDED.recorded_at`;
    return n > 0;
  },

  /** Trips of the vehicle whose active window overlaps [from, to]. */
  candidateTrips(db: Db, vehicleId: string, from: Date, to: Date) {
    return db.$queryRaw<CandidateTrip[]>`
      SELECT id, status::text AS status, started_at AS "startedAt", ended_at AS "endedAt"
      FROM trips
      WHERE vehicle_id = ${vehicleId}::uuid AND status IN ('IN_PROGRESS', 'COMPLETED')
        AND started_at <= ${to} AND (ended_at IS NULL OR ended_at >= ${from})
      ORDER BY started_at DESC`;
  },

  touchDevice(db: Db, deviceId: string) {
    return db.gpsDevice.update({ where: { id: deviceId }, data: { lastSeenAt: new Date() } });
  },

  /** Raw points of a vehicle in a time window, ordered by recorded_at (uses the composite index). */
  loadPoints(vehicleId: string, from: Date, to: Date, db: Db = prisma, limit = MAX_JOURNEY_POINTS) {
    return db.$queryRaw<RawGpsPoint[]>`
      SELECT id::text AS id, ST_Y(location::geometry) AS lat, ST_X(location::geometry) AS lng,
             speed_kmh AS "speedKmh", heading, accuracy, altitude, recorded_at AS "recordedAt"
      FROM gps_positions
      WHERE vehicle_id = ${vehicleId}::uuid AND recorded_at >= ${from} AND recorded_at <= ${to}
      ORDER BY recorded_at
      LIMIT ${limit}`;
  },

  countPoints(vehicleId: string, from: Date, to: Date) {
    return prisma.$queryRaw<Array<{ n: bigint }>>`
      SELECT count(*) AS n FROM gps_positions
      WHERE vehicle_id = ${vehicleId}::uuid AND recorded_at >= ${from} AND recorded_at <= ${to}`;
  },

  /** Raw (unprocessed) history page, for auditing / export. */
  rawHistory(vehicleId: string, from: Date, to: Date, limit: number, offset: number) {
    return prisma.$queryRaw<Array<Record<string, unknown>>>`
      SELECT id::text AS id, device_id AS "deviceId", trip_id AS "tripId",
             ST_Y(location::geometry) AS lat, ST_X(location::geometry) AS lng,
             speed_kmh AS "speedKmh", heading, altitude, accuracy, source::text AS source,
             recorded_at AS "recordedAt", received_at AS "receivedAt"
      FROM gps_positions
      WHERE vehicle_id = ${vehicleId}::uuid AND recorded_at >= ${from} AND recorded_at <= ${to}
      ORDER BY recorded_at
      LIMIT ${limit} OFFSET ${offset}`;
  },
};
