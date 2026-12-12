import { bearingDeg, haversineMeters, isValidCoordinate, simplifyIndexes } from '../utils/geo';

/**
 * Journey Processing Service
 * --------------------------
 * Pure, deterministic processing of raw GPS points into a journey:
 *   sort -> flag duplicates / invalid / low-accuracy / speed outliers ->
 *   distance (Haversine) -> stops -> signal-loss gaps -> speeds -> GeoJSON.
 *
 * Raw GPS rows are never modified: flags are computed on the fly and only
 * the response is simplified / down-sampled.
 */

export interface JourneyConfig {
  stopSpeedKmh: number;
  stopMinSeconds: number;
  signalGapSeconds: number;
  maxAccuracyMeters: number;
  maxSpeedKmh: number;
}

export interface RawGpsPoint {
  id: string;
  lat: number;
  lng: number;
  speedKmh: number | null;
  heading: number | null;
  accuracy: number | null;
  altitude: number | null;
  recordedAt: Date;
}

export type PointFlag = 'VALID' | 'DUPLICATE' | 'INVALID' | 'LOW_ACCURACY' | 'OUTLIER';

export interface JourneyPoint {
  id: string;
  lat: number;
  lng: number;
  /** ISO-8601 UTC timestamp of the GPS fix (recorded_at). */
  t: string;
  /** Reported speed, or speed derived from the previous valid point. */
  speedKmh: number;
  heading: number | null;
  accuracy: number | null;
  altitude: number | null;
  /** Cumulative actual distance from the first valid point (metres). */
  distanceFromStart: number;
}

export interface FlaggedPoint {
  id: string;
  lat: number;
  lng: number;
  t: string;
  flag: Exclude<PointFlag, 'VALID'>;
}

export interface Stop {
  startTime: string;
  endTime: string;
  durationSeconds: number;
  lat: number;
  lng: number;
}

export interface SignalGap {
  startTime: string;
  endTime: string;
  durationSeconds: number;
  distanceMeters: number;
  from: { lat: number; lng: number };
  to: { lat: number; lng: number };
}

export interface JourneySummary {
  totalPoints: number;
  validPoints: number;
  duplicatePoints: number;
  invalidPoints: number;
  lowAccuracyPoints: number;
  outlierPoints: number;
  startTime: string | null;
  endTime: string | null;
  /** Distance along recorded GPS points (metres). */
  distanceMeters: number;
  /** Straight-line distance across signal-loss gaps (metres, estimated). */
  estimatedDistanceMeters: number;
  totalDistanceMeters: number;
  durationSeconds: number;
  movingSeconds: number;
  stoppedSeconds: number;
  signalLostSeconds: number;
  avgSpeedKmh: number;
  avgMovingSpeedKmh: number;
  maxSpeedKmh: number;
  stopCount: number;
  gapCount: number;
}

export interface GeoJsonFeature {
  type: 'Feature';
  geometry: { type: 'LineString'; coordinates: number[][] } | { type: 'Point'; coordinates: number[] };
  properties: Record<string, unknown>;
}

export interface JourneyResult {
  summary: JourneySummary;
  points: JourneyPoint[];
  anomalies: FlaggedPoint[];
  stops: Stop[];
  gaps: SignalGap[];
  geojson: { type: 'FeatureCollection'; features: GeoJsonFeature[] };
  display: { simplifyToleranceMeters: number; returnedPoints: number; downsampled: boolean };
}

export interface ProcessOptions {
  /** RDP tolerance (m) applied to the drawn polyline only. 0 = no simplification. */
  simplifyToleranceMeters?: number;
  /** Maximum number of playback points returned (down-sampled evenly). */
  maxPoints?: number;
}

/** Consecutive outliers after which we accept that the vehicle really moved (re-anchor). */
const OUTLIER_REANCHOR = 3;

const round = (v: number, d = 1) => Math.round(v * 10 ** d) / 10 ** d;

export function classifyPoints(points: RawGpsPoint[], cfg: JourneyConfig) {
  const sorted = [...points].sort(
    (a, b) => a.recordedAt.getTime() - b.recordedAt.getTime() || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
  const flags: PointFlag[] = new Array(sorted.length);
  let lastValid = -1;
  let lastSeenTs = Number.NaN;
  let lastSeenKey = '';
  let outlierRun = 0;

  for (let i = 0; i < sorted.length; i++) {
    const p = sorted[i];
    const ts = p.recordedAt.getTime();
    if (!isValidCoordinate(p.lat, p.lng) || Number.isNaN(ts)) {
      flags[i] = 'INVALID';
      continue;
    }
    const key = `${ts}|${p.lat.toFixed(6)}|${p.lng.toFixed(6)}`;
    if (ts === lastSeenTs || key === lastSeenKey) {
      flags[i] = 'DUPLICATE';
      continue;
    }
    lastSeenTs = ts;
    lastSeenKey = key;

    if (p.accuracy !== null && p.accuracy > cfg.maxAccuracyMeters) {
      flags[i] = 'LOW_ACCURACY';
      continue;
    }
    if (lastValid >= 0) {
      const lv = sorted[lastValid];
      const dt = (ts - lv.recordedAt.getTime()) / 1000;
      const implied = (haversineMeters(lv, p) / dt) * 3.6;
      if (implied > cfg.maxSpeedKmh) {
        outlierRun++;
        if (outlierRun < OUTLIER_REANCHOR) {
          flags[i] = 'OUTLIER';
          continue;
        }
      }
    }
    outlierRun = 0;
    flags[i] = 'VALID';
    lastValid = i;
  }
  return { sorted, flags };
}

export function processJourney(points: RawGpsPoint[], cfg: JourneyConfig, opts: ProcessOptions = {}): JourneyResult {
  const { sorted, flags } = classifyPoints(points, cfg);
  const counts = { DUPLICATE: 0, INVALID: 0, LOW_ACCURACY: 0, OUTLIER: 0, VALID: 0 };
  const anomalies: FlaggedPoint[] = [];
  const valid: RawGpsPoint[] = [];
  sorted.forEach((p, i) => {
    counts[flags[i]]++;
    if (flags[i] === 'VALID') valid.push(p);
    else if (anomalies.length < 2000 && flags[i] !== 'INVALID') {
      anomalies.push({ id: p.id, lat: p.lat, lng: p.lng, t: p.recordedAt.toISOString(), flag: flags[i] as never });
    }
  });

  // ---- distance, runs (continuous segments) and gaps
  const runs: number[][] = [];
  const gaps: SignalGap[] = [];
  const speed: number[] = new Array(valid.length).fill(0);
  const heading: Array<number | null> = new Array(valid.length).fill(null);
  const cum: number[] = new Array(valid.length).fill(0);
  let distance = 0;
  let estimated = 0;
  let signalLost = 0;

  for (let i = 0; i < valid.length; i++) {
    const p = valid[i];
    if (i === 0) {
      runs.push([0]);
      speed[0] = p.speedKmh ?? 0;
      heading[0] = p.heading;
      continue;
    }
    const a = valid[i - 1];
    const dt = (p.recordedAt.getTime() - a.recordedAt.getTime()) / 1000;
    const d = haversineMeters(a, p);
    if (dt > cfg.signalGapSeconds) {
      signalLost += dt;
      estimated += d;
      gaps.push({
        startTime: a.recordedAt.toISOString(),
        endTime: p.recordedAt.toISOString(),
        durationSeconds: Math.round(dt),
        distanceMeters: round(d),
        from: { lat: a.lat, lng: a.lng },
        to: { lat: p.lat, lng: p.lng },
      });
      runs.push([i]);
      speed[i] = p.speedKmh ?? 0;
    } else {
      distance += d;
      runs[runs.length - 1].push(i);
      speed[i] = p.speedKmh ?? (dt > 0 ? (d / dt) * 3.6 : 0);
    }
    heading[i] = p.heading ?? (d > 2 ? round(bearingDeg(a, p)) : heading[i - 1]);
    cum[i] = distance;
  }

  // ---- stops: maximal stationary sequences inside a continuous run
  const stops: Stop[] = [];
  for (const run of runs) {
    let s = -1;
    const flush = (endIdx: number) => {
      if (s < 0) return;
      const a = valid[run[s]];
      const b = valid[run[endIdx]];
      const dur = (b.recordedAt.getTime() - a.recordedAt.getTime()) / 1000;
      if (dur >= cfg.stopMinSeconds) {
        let lat = 0, lng = 0;
        for (let k = s; k <= endIdx; k++) {
          lat += valid[run[k]].lat;
          lng += valid[run[k]].lng;
        }
        const n = endIdx - s + 1;
        stops.push({
          startTime: a.recordedAt.toISOString(),
          endTime: b.recordedAt.toISOString(),
          durationSeconds: Math.round(dur),
          lat: lat / n,
          lng: lng / n,
        });
      }
      s = -1;
    };
    for (let k = 0; k < run.length; k++) {
      if (speed[run[k]] < cfg.stopSpeedKmh) {
        if (s < 0) s = k;
      } else {
        flush(k - 1);
      }
    }
    flush(run.length - 1);
  }

  const first = valid[0];
  const last = valid[valid.length - 1];
  const duration = valid.length > 1 ? (last.recordedAt.getTime() - first.recordedAt.getTime()) / 1000 : 0;
  const stopped = stops.reduce((acc, s) => acc + s.durationSeconds, 0);
  const moving = Math.max(0, duration - stopped - signalLost);
  const maxSpeed = speed.reduce((m, v) => Math.max(m, v), 0);

  const summary: JourneySummary = {
    totalPoints: sorted.length,
    validPoints: counts.VALID,
    duplicatePoints: counts.DUPLICATE,
    invalidPoints: counts.INVALID,
    lowAccuracyPoints: counts.LOW_ACCURACY,
    outlierPoints: counts.OUTLIER,
    startTime: first ? first.recordedAt.toISOString() : null,
    endTime: last ? last.recordedAt.toISOString() : null,
    distanceMeters: round(distance),
    estimatedDistanceMeters: round(estimated),
    totalDistanceMeters: round(distance + estimated),
    durationSeconds: Math.round(duration),
    movingSeconds: Math.round(moving),
    stoppedSeconds: Math.round(stopped),
    signalLostSeconds: Math.round(signalLost),
    avgSpeedKmh: duration > 0 ? round(((distance + estimated) / duration) * 3.6) : 0,
    avgMovingSpeedKmh: moving > 0 ? round((distance / moving) * 3.6) : 0,
    maxSpeedKmh: round(maxSpeed),
    stopCount: stops.length,
    gapCount: gaps.length,
  };

  // ---- GeoJSON (only the drawn geometry is simplified)
  const tol = opts.simplifyToleranceMeters ?? 0;
  const features: GeoJsonFeature[] = [];
  runs.forEach((run, idx) => {
    if (run.length < 2) return;
    const pts = run.map((i) => valid[i]);
    const keep = simplifyIndexes(pts, tol);
    features.push({
      type: 'Feature',
      geometry: { type: 'LineString', coordinates: keep.map((k) => [pts[k].lng, pts[k].lat]) },
      properties: {
        kind: 'actual',
        segment: idx,
        startTime: pts[0].recordedAt.toISOString(),
        endTime: pts[pts.length - 1].recordedAt.toISOString(),
        pointCount: pts.length,
      },
    });
  });
  for (const g of gaps) {
    features.push({
      type: 'Feature',
      geometry: { type: 'LineString', coordinates: [[g.from.lng, g.from.lat], [g.to.lng, g.to.lat]] },
      properties: { kind: 'estimated', ...g, from: undefined, to: undefined },
    });
  }
  if (first) {
    features.push({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [first.lng, first.lat] },
      properties: { kind: 'start', time: first.recordedAt.toISOString() },
    });
    features.push({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [last.lng, last.lat] },
      properties: { kind: 'end', time: last.recordedAt.toISOString() },
    });
  }
  for (const s of stops) {
    features.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [s.lng, s.lat] }, properties: { kind: 'stop', ...s } });
  }

  // ---- playback points (evenly down-sampled when requested)
  const maxPoints = opts.maxPoints && opts.maxPoints > 1 ? opts.maxPoints : Infinity;
  let idxs = valid.map((_, i) => i);
  let downsampled = false;
  if (idxs.length > maxPoints) {
    const step = (idxs.length - 1) / (maxPoints - 1);
    idxs = Array.from({ length: maxPoints }, (_, k) => Math.round(k * step));
    downsampled = true;
  }
  const outPoints: JourneyPoint[] = idxs.map((i) => ({
    id: valid[i].id,
    lat: valid[i].lat,
    lng: valid[i].lng,
    t: valid[i].recordedAt.toISOString(),
    speedKmh: round(speed[i]),
    heading: heading[i] === null ? null : round(heading[i] as number),
    accuracy: valid[i].accuracy,
    altitude: valid[i].altitude,
    distanceFromStart: round(cum[i]),
  }));

  return {
    summary,
    points: outPoints,
    anomalies,
    stops,
    gaps,
    geojson: { type: 'FeatureCollection', features },
    display: { simplifyToleranceMeters: tol, returnedPoints: outPoints.length, downsampled },
  };
}
