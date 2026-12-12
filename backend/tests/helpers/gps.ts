import { destination, type LatLng } from '../../src/utils/geo';

/** Ben Thanh market, Ho Chi Minh City. */
export const ORIGIN: LatLng = { lat: 10.772, lng: 106.698 };

export interface TrackPoint {
  latitude: number;
  longitude: number;
  speed?: number;
  accuracy?: number;
  recordedAt: string;
}

/**
 * Straight track heading east: `count` points `stepSeconds` apart, each
 * `stepMeters` further along, starting at `startMs`.
 */
export function straightTrack(startMs: number, count: number, stepSeconds = 10, stepMeters = 100, from: LatLng = ORIGIN): TrackPoint[] {
  return Array.from({ length: count }, (_, i) => {
    const p = destination(from, 90, i * stepMeters);
    return {
      latitude: Number(p.lat.toFixed(7)),
      longitude: Number(p.lng.toFixed(7)),
      speed: (stepMeters / stepSeconds) * 3.6,
      accuracy: 5,
      recordedAt: new Date(startMs + i * stepSeconds * 1000).toISOString(),
    };
  });
}
