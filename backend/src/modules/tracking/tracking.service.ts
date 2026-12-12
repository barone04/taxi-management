import { getSettings } from '../../services/settings.service';
import type { AuthUser } from '../../types/auth';
import { AppError } from '../../utils/errors';
import { vehiclesService } from '../vehicles/vehicles.service';
import { trackingRepository, type TrackingFilter, type TrackingRow } from './tracking.repository';

export type SignalStatus = 'ONLINE' | 'LOST' | 'NO_DATA';

export function toTrackingDto(r: TrackingRow, signalLostSeconds: number, now = Date.now()) {
  const ageSeconds = r.recordedAt ? Math.max(0, Math.round((now - r.recordedAt.getTime()) / 1000)) : null;
  const signal: SignalStatus = ageSeconds === null ? 'NO_DATA' : ageSeconds > signalLostSeconds ? 'LOST' : 'ONLINE';
  return {
    vehicleId: r.vehicleId,
    vehicleCode: r.vehicleCode,
    licensePlate: r.licensePlate,
    brand: r.brand,
    model: r.model,
    status: r.vehicleStatus,
    position:
      r.lat !== null && r.lng !== null
        ? {
            gpsPositionId: r.gpsPositionId,
            lat: r.lat,
            lng: r.lng,
            speedKmh: r.speedKmh,
            heading: r.heading,
            accuracy: r.accuracy,
            recordedAt: r.recordedAt,
            receivedAt: r.receivedAt,
          }
        : null,
    signal: { status: signal, lastRecordedAt: r.recordedAt, ageSeconds, thresholdSeconds: signalLostSeconds },
    driver: r.driverId ? { id: r.driverId, driverCode: r.driverCode, fullName: r.driverName, phone: r.driverPhone } : null,
    trip: r.tripId
      ? {
          id: r.tripId,
          tripCode: r.tripCode,
          status: r.tripStatus,
          startedAt: r.tripStartedAt,
          pickupAddress: r.pickupAddress,
          dropoffAddress: r.dropoffAddress,
        }
      : null,
    device: r.deviceCode ? { deviceCode: r.deviceCode, lastSeenAt: r.deviceLastSeenAt } : null,
  };
}
export type TrackingDto = ReturnType<typeof toTrackingDto>;

export const trackingService = {
  async list(filter: TrackingFilter & { signal?: SignalStatus }) {
    const settings = await getSettings();
    const threshold = settings['tracking.signalLostSeconds'];
    let items = (await trackingRepository.list(filter)).map((r) => toTrackingDto(r, threshold));
    if (filter.signal) items = items.filter((i) => i.signal.status === filter.signal);
    const summary = {
      total: items.length,
      online: items.filter((i) => i.signal.status === 'ONLINE').length,
      lost: items.filter((i) => i.signal.status === 'LOST').length,
      noData: items.filter((i) => i.signal.status === 'NO_DATA').length,
      byStatus: items.reduce<Record<string, number>>((acc, i) => ((acc[i.status] = (acc[i.status] ?? 0) + 1), acc), {}),
    };
    return { items, meta: { signalLostSeconds: threshold, serverTime: new Date().toISOString(), summary } };
  },

  async getOne(vehicleId: string, trailMinutes: number, user: AuthUser) {
    await vehiclesService.assertCanView(vehicleId, user);
    const settings = await getSettings();
    const rows = await trackingRepository.list({ vehicleId });
    if (!rows[0]) throw AppError.notFound('Phương tiện');
    const dto = toTrackingDto(rows[0], settings['tracking.signalLostSeconds']);
    const trail = trailMinutes > 0 ? (await trackingRepository.trail(vehicleId, new Date(Date.now() - trailMinutes * 60_000))).reverse() : [];
    return { ...dto, trail };
  },

  /** Snapshot of one vehicle used for realtime broadcasts. */
  async snapshot(vehicleId: string) {
    const settings = await getSettings();
    const rows = await trackingRepository.list({ vehicleId });
    return rows[0] ? toTrackingDto(rows[0], settings['tracking.signalLostSeconds']) : null;
  },
};
