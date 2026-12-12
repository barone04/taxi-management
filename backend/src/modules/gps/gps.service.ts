import { logger } from '../../config/logger';
import { prisma } from '../../database/prisma';
import { processJourney } from '../../services/journey-processing.service';
import { emitVehicle, SocketEvents } from '../../services/realtime.service';
import { getSettings, journeyConfigFrom } from '../../services/settings.service';
import type { AuthUser, DeviceAuth } from '../../types/auth';
import { AppError } from '../../utils/errors';
import { isValidCoordinate } from '../../utils/geo';
import { trackingService } from '../tracking/tracking.service';
import { gpsRepository, type CandidateTrip, type InsertGpsRow } from './gps.repository';
import type { GpsPointInput } from './gps.schema';

export interface IngestResult {
  received: number;
  accepted: number;
  duplicates: number;
  rejected: Array<{ index: number; reason: string }>;
  lastPositionUpdated: boolean;
  positions: Array<{ id: string; recordedAt: Date; tripId: string | null }>;
}

interface Source {
  vehicleId: string;
  deviceId: string | null;
  deviceCode: string | null;
  source: 'DEVICE' | 'DRIVER_APP';
}

/** Resolve which vehicle / device the data belongs to from the authenticated principal. */
async function resolveSource(device?: DeviceAuth, user?: AuthUser): Promise<Source> {
  if (device) return { vehicleId: device.vehicleId, deviceId: device.deviceId, deviceCode: device.deviceCode, source: 'DEVICE' };
  if (user?.role === 'DRIVER' && user.driverId) {
    const a = await prisma.vehicleAssignment.findFirst({
      where: { driverId: user.driverId, unassignedAt: null },
      include: { vehicle: { select: { gpsDevice: { select: { id: true } } } } },
    });
    if (!a) throw AppError.forbidden('Tài xế chưa được phân công phương tiện');
    return { vehicleId: a.vehicleId, deviceId: null, deviceCode: null, source: 'DRIVER_APP' };
  }
  throw AppError.forbidden('Chỉ thiết bị GPS hoặc ứng dụng tài xế được gửi dữ liệu định vị');
}

function tripFor(t: Date, trips: CandidateTrip[]): string | null {
  const ms = t.getTime();
  const hit = trips.find((tr) => tr.startedAt.getTime() <= ms && (!tr.endedAt || ms <= tr.endedAt.getTime()));
  return hit?.id ?? null;
}

export const gpsService = {
  /**
   * GPS ingestion pipeline (single point or batch):
   *  1. authenticate source (device API key or driver JWT) -> vehicle
   *  2. validate coordinates / timestamps, drop in-batch duplicates
   *  3. link to trip by vehicle + recorded_at
   *  4. one transaction: bulk insert (ON CONFLICT skip duplicates), update
   *     latest position only if newer (out-of-order safe), touch device
   *  5. after commit: publish realtime event
   */
  async ingest(points: GpsPointInput[], auth: { device?: DeviceAuth; user?: AuthUser }): Promise<IngestResult> {
    const src = await resolveSource(auth.device, auth.user);
    const settings = await getSettings();
    const now = Date.now();
    const maxFuture = now + settings['gps.maxFutureSkewSeconds'] * 1000;
    const retentionDays = settings['gps.retentionDays'];
    const minPast = retentionDays > 0 ? now - retentionDays * 86_400_000 : 0;

    const rejected: IngestResult['rejected'] = [];
    const seen = new Set<number>();
    const valid: Array<{ p: GpsPointInput; index: number }> = [];
    let inBatchDuplicates = 0;

    points.forEach((p, index) => {
      const ts = p.recordedAt.getTime();
      if (p.vehicleId && p.vehicleId !== src.vehicleId) return rejected.push({ index, reason: 'VEHICLE_MISMATCH' });
      if (p.deviceId && src.deviceId && p.deviceId !== src.deviceId && p.deviceId !== src.deviceCode) {
        return rejected.push({ index, reason: 'DEVICE_MISMATCH' });
      }
      if (!isValidCoordinate(p.latitude, p.longitude)) return rejected.push({ index, reason: 'INVALID_COORDINATES' });
      if (Number.isNaN(ts)) return rejected.push({ index, reason: 'INVALID_TIMESTAMP' });
      if (ts > maxFuture) return rejected.push({ index, reason: 'TIMESTAMP_IN_FUTURE' });
      if (ts < minPast) return rejected.push({ index, reason: 'TIMESTAMP_TOO_OLD' });
      if (seen.has(ts)) {
        inBatchDuplicates++;
        return undefined;
      }
      seen.add(ts);
      valid.push({ p, index });
      return undefined;
    });

    if (!valid.length) {
      return { received: points.length, accepted: 0, duplicates: inBatchDuplicates, rejected, lastPositionUpdated: false, positions: [] };
    }

    const times = valid.map((v) => v.p.recordedAt.getTime());
    const from = new Date(Math.min(...times));
    const to = new Date(Math.max(...times));

    const result = await prisma.$transaction(async (tx) => {
      const trips = await gpsRepository.candidateTrips(tx, src.vehicleId, from, to);
      const rows: InsertGpsRow[] = valid.map(({ p }) => ({
        deviceId: src.deviceId,
        vehicleId: src.vehicleId,
        tripId: tripFor(p.recordedAt, trips),
        lat: p.latitude,
        lng: p.longitude,
        speedKmh: p.speed ?? null,
        heading: p.heading ?? null,
        altitude: p.altitude ?? null,
        accuracy: p.accuracy ?? null,
        source: src.source,
        recordedAt: p.recordedAt,
      }));
      const inserted = await gpsRepository.insertMany(tx, rows);
      let updated = false;
      if (inserted.length) {
        const newest = inserted.reduce((a, b) => (b.recordedAt > a.recordedAt ? b : a));
        updated = await gpsRepository.upsertLastPosition(tx, newest.id);
      }
      if (src.deviceId) await gpsRepository.touchDevice(tx, src.deviceId);
      return { inserted, updated };
    });

    if (result.updated) {
      // Fire-and-forget: realtime delivery must never fail an ingestion request.
      trackingService
        .snapshot(src.vehicleId)
        .then((snap) => snap && emitVehicle(src.vehicleId, SocketEvents.VEHICLE_POSITION, snap))
        .catch((err) => logger.warn({ err }, 'failed to publish vehicle position'));
    }

    return {
      received: points.length,
      accepted: result.inserted.length,
      duplicates: inBatchDuplicates + (valid.length - result.inserted.length),
      rejected,
      lastPositionUpdated: result.updated,
      positions: result.inserted.map((r) => ({ id: r.id, recordedAt: r.recordedAt, tripId: r.tripId })),
    };
  },

  /** Journey (processed) or raw GPS history of a vehicle in an arbitrary time window. */
  async history(
    vehicleId: string,
    q: { from: Date; to: Date; simplify: number; maxPoints: number; format: 'journey' | 'raw'; page: number; pageSize: number },
  ) {
    if (q.to <= q.from) throw AppError.badRequest('Thời gian kết thúc phải sau thời gian bắt đầu');
    if (q.to.getTime() - q.from.getTime() > 31 * 86_400_000) throw AppError.badRequest('Khoảng thời gian tối đa 31 ngày');
    const vehicle = await prisma.vehicle.findUnique({
      where: { id: vehicleId },
      select: { id: true, vehicleCode: true, licensePlate: true, brand: true, model: true },
    });
    if (!vehicle) throw AppError.notFound('Phương tiện');

    if (q.format === 'raw') {
      const [rows, count] = await Promise.all([
        gpsRepository.rawHistory(vehicleId, q.from, q.to, q.pageSize, (q.page - 1) * q.pageSize),
        gpsRepository.countPoints(vehicleId, q.from, q.to),
      ]);
      const total = Number(count[0]?.n ?? 0);
      return { data: { vehicle, points: rows }, meta: { page: q.page, pageSize: q.pageSize, total, totalPages: Math.ceil(total / q.pageSize) } };
    }

    const settings = await getSettings();
    const points = await gpsRepository.loadPoints(vehicleId, q.from, q.to);
    const journey = processJourney(points, journeyConfigFrom(settings), {
      simplifyToleranceMeters: q.simplify,
      maxPoints: q.maxPoints,
    });
    const trips = await prisma.trip.findMany({
      where: {
        vehicleId,
        startedAt: { lte: q.to },
        OR: [{ endedAt: null }, { endedAt: { gte: q.from } }],
      },
      select: { id: true, tripCode: true, status: true, startedAt: true, endedAt: true, driver: { select: { fullName: true } } },
      orderBy: { startedAt: 'asc' },
    });
    return { data: { vehicle, from: q.from, to: q.to, trips, journey } };
  },
};
