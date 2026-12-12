import { Prisma } from '@prisma/client';
import { env } from '../../config/env';
import { prisma, type Db } from '../../database/prisma';
import type { ListTripsQuery } from './trips.schema';

export interface TripRow {
  id: string;
  tripCode: string;
  status: string;
  vehicleId: string | null;
  vehicleCode: string | null;
  licensePlate: string | null;
  driverId: string | null;
  driverCode: string | null;
  driverName: string | null;
  driverPhone: string | null;
  customerName: string | null;
  customerPhone: string | null;
  pickupAddress: string;
  dropoffAddress: string;
  pickupLat: number | null;
  pickupLng: number | null;
  dropoffLat: number | null;
  dropoffLng: number | null;
  requestedAt: Date;
  assignedAt: Date | null;
  startedAt: Date | null;
  endedAt: Date | null;
  cancelledAt: Date | null;
  cancelReason: string | null;
  distanceMeters: number | null;
  durationSeconds: number | null;
  fareAmount: string | null;
  notes: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export function toTripDto(r: TripRow) {
  return {
    id: r.id,
    tripCode: r.tripCode,
    status: r.status,
    vehicle: r.vehicleId ? { id: r.vehicleId, vehicleCode: r.vehicleCode, licensePlate: r.licensePlate } : null,
    driver: r.driverId ? { id: r.driverId, driverCode: r.driverCode, fullName: r.driverName, phone: r.driverPhone } : null,
    customerName: r.customerName,
    customerPhone: r.customerPhone,
    pickupAddress: r.pickupAddress,
    dropoffAddress: r.dropoffAddress,
    pickupLocation: r.pickupLat !== null && r.pickupLng !== null ? { lat: r.pickupLat, lng: r.pickupLng } : null,
    dropoffLocation: r.dropoffLat !== null && r.dropoffLng !== null ? { lat: r.dropoffLat, lng: r.dropoffLng } : null,
    requestedAt: r.requestedAt,
    assignedAt: r.assignedAt,
    startedAt: r.startedAt,
    endedAt: r.endedAt,
    cancelledAt: r.cancelledAt,
    cancelReason: r.cancelReason,
    distanceMeters: r.distanceMeters,
    durationSeconds: r.durationSeconds,
    fareAmount: r.fareAmount === null ? null : Number(r.fareAmount),
    notes: r.notes,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  };
}
export type TripDto = ReturnType<typeof toTripDto>;

const SELECT = Prisma.sql`
  SELECT t.id, t.trip_code AS "tripCode", t.status::text AS status,
         t.vehicle_id AS "vehicleId", v.vehicle_code AS "vehicleCode", v.license_plate AS "licensePlate",
         t.driver_id AS "driverId", d.driver_code AS "driverCode", d.full_name AS "driverName", d.phone AS "driverPhone",
         t.customer_name AS "customerName", t.customer_phone AS "customerPhone",
         t.pickup_address AS "pickupAddress", t.dropoff_address AS "dropoffAddress",
         t.pickup_lat AS "pickupLat", t.pickup_lng AS "pickupLng", t.dropoff_lat AS "dropoffLat", t.dropoff_lng AS "dropoffLng",
         t.requested_at AS "requestedAt", t.assigned_at AS "assignedAt", t.started_at AS "startedAt", t.ended_at AS "endedAt",
         t.cancelled_at AS "cancelledAt", t.cancel_reason AS "cancelReason",
         t.distance_meters AS "distanceMeters", t.duration_seconds AS "durationSeconds", t.fare_amount::text AS "fareAmount",
         t.notes, t.created_at AS "createdAt", t.updated_at AS "updatedAt"
  FROM trips t
  LEFT JOIN vehicles v ON v.id = t.vehicle_id
  LEFT JOIN drivers d ON d.id = t.driver_id`;

const SORT_COLUMNS: Record<ListTripsQuery['sortBy'], string> = {
  requestedAt: 't.requested_at',
  startedAt: 't.started_at',
  endedAt: 't.ended_at',
  tripCode: 't.trip_code',
  distanceMeters: 't.distance_meters',
  durationSeconds: 't.duration_seconds',
  fareAmount: 't.fare_amount',
  status: 't.status',
};

type SearchQuery = Partial<ListTripsQuery> & Pick<ListTripsQuery, 'page' | 'pageSize' | 'sortBy' | 'sortOrder'>;

function buildWhere(q: SearchQuery) {
  const tz = env.APP_TIMEZONE;
  const activityStart = Prisma.sql`COALESCE(t.started_at, t.requested_at)`;
  const activityEnd = Prisma.sql`COALESCE(t.ended_at, t.cancelled_at, CASE WHEN t.status = 'IN_PROGRESS' THEN now() END, t.started_at, t.requested_at)`;
  const c: Prisma.Sql[] = [];
  if (q.search) {
    const like = `%${q.search.replace(/[\\%_]/g, (m) => '\\' + m)}%`;
    c.push(Prisma.sql`(t.trip_code ILIKE ${like} OR v.license_plate ILIKE ${like} OR v.vehicle_code ILIKE ${like}
      OR d.full_name ILIKE ${like} OR d.driver_code ILIKE ${like} OR t.customer_name ILIKE ${like}
      OR t.customer_phone ILIKE ${like} OR t.pickup_address ILIKE ${like} OR t.dropoff_address ILIKE ${like})`);
  }
  if (q.tripCode) c.push(Prisma.sql`t.trip_code ILIKE ${`%${q.tripCode}%`}`);
  if (q.vehicleId) c.push(Prisma.sql`t.vehicle_id = ${q.vehicleId}::uuid`);
  if (q.licensePlate) c.push(Prisma.sql`v.license_plate ILIKE ${`%${q.licensePlate}%`}`);
  if (q.driverId) c.push(Prisma.sql`t.driver_id = ${q.driverId}::uuid`);
  if (q.status?.length) c.push(Prisma.sql`t.status::text IN (${Prisma.join(q.status)})`);
  if (q.date) c.push(Prisma.sql`(${activityStart} AT TIME ZONE ${tz})::date = ${q.date}::date`);
  // Trips whose activity window overlaps [from, to]
  if (q.from) c.push(Prisma.sql`${activityEnd} >= ${q.from}`);
  if (q.to) c.push(Prisma.sql`${activityStart} <= ${q.to}`);
  if (q.timeFrom) c.push(Prisma.sql`(${activityStart} AT TIME ZONE ${tz})::time >= ${q.timeFrom}::time`);
  if (q.timeTo) c.push(Prisma.sql`(${activityStart} AT TIME ZONE ${tz})::time <= ${q.timeTo}::time`);
  return c.length ? Prisma.sql`WHERE ${Prisma.join(c, ' AND ')}` : Prisma.empty;
}

export const tripsRepository = {
  async search(q: SearchQuery) {
    const where = buildWhere(q);
    const order = Prisma.raw(`${SORT_COLUMNS[q.sortBy]} ${q.sortOrder === 'asc' ? 'ASC' : 'DESC'} NULLS LAST, t.id`);
    const offset = (q.page - 1) * q.pageSize;
    const [rows, count] = await Promise.all([
      prisma.$queryRaw<TripRow[]>`${SELECT} ${where} ORDER BY ${order} LIMIT ${q.pageSize} OFFSET ${offset}`,
      prisma.$queryRaw<Array<{ total: bigint }>>`SELECT count(*) AS total FROM trips t
        LEFT JOIN vehicles v ON v.id = t.vehicle_id LEFT JOIN drivers d ON d.id = t.driver_id ${where}`,
    ]);
    return { items: rows.map(toTripDto), total: Number(count[0]?.total ?? 0) };
  },

  async findById(id: string, db: Db = prisma) {
    const rows = await db.$queryRaw<TripRow[]>`${SELECT} WHERE t.id = ${id}::uuid`;
    return rows[0] ? toTripDto(rows[0]) : null;
  },

  /** Row lock to serialise concurrent state transitions of one trip. */
  async lock(db: Db, id: string) {
    const rows = await db.$queryRaw<Array<{ id: string; status: string }>>`
      SELECT id, status::text AS status FROM trips WHERE id = ${id}::uuid FOR UPDATE`;
    return rows[0] ?? null;
  },

  async nextTripCode(db: Db) {
    const rows = await db.$queryRaw<Array<{ code: string }>>`
      SELECT 'TR' || to_char(now() AT TIME ZONE ${env.APP_TIMEZONE}, 'YYMMDD') || '-' || lpad(nextval('trip_code_seq')::text, 6, '0') AS code`;
    return rows[0].code;
  },

  setLocations(db: Db, id: string, pickup?: { lat: number; lng: number } | null, dropoff?: { lat: number; lng: number } | null) {
    const sets: Prisma.Sql[] = [];
    const pt = (p: { lat: number; lng: number } | null) =>
      p ? Prisma.sql`ST_SetSRID(ST_MakePoint(${p.lng}, ${p.lat}), 4326)::geography` : Prisma.sql`NULL`;
    if (pickup !== undefined) sets.push(Prisma.sql`pickup_location = ${pt(pickup)}`);
    if (dropoff !== undefined) sets.push(Prisma.sql`dropoff_location = ${pt(dropoff)}`);
    if (!sets.length) return Promise.resolve(0);
    return db.$executeRaw`UPDATE trips SET ${Prisma.join(sets, ', ')} WHERE id = ${id}::uuid`;
  },

  addHistory(db: Db, data: { tripId: string; previousStatus: string | null; newStatus: string; changedBy: string | null; reason?: string | null; changedAt?: Date }) {
    return db.tripStatusHistory.create({
      data: {
        tripId: data.tripId,
        previousStatus: data.previousStatus as never,
        newStatus: data.newStatus as never,
        changedBy: data.changedBy,
        reason: data.reason ?? null,
        changedAt: data.changedAt ?? new Date(),
      },
    });
  },

  history(tripId: string) {
    return prisma.tripStatusHistory.findMany({
      where: { tripId },
      orderBy: { changedAt: 'asc' },
      include: { changedByUser: { select: { id: true, username: true, fullName: true } } },
    });
  },

  /** Link GPS points recorded during the trip window that are not yet linked (e.g. late data). */
  linkPositions(db: Db, tripId: string, vehicleId: string, from: Date, to: Date | null) {
    return db.$executeRaw`
      UPDATE gps_positions SET trip_id = ${tripId}::uuid
      WHERE vehicle_id = ${vehicleId}::uuid AND trip_id IS NULL
        AND recorded_at >= ${from} AND (${to}::timestamptz IS NULL OR recorded_at <= ${to}::timestamptz)`;
  },
};
