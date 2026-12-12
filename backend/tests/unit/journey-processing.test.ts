import { describe, expect, it } from 'vitest';
import {
  classifyPoints,
  processJourney,
  type JourneyConfig,
  type RawGpsPoint,
} from '../../src/services/journey-processing.service';
import { destination, haversineMeters, type LatLng } from '../../src/utils/geo';

const CFG: JourneyConfig = {
  stopSpeedKmh: 3,
  stopMinSeconds: 120,
  signalGapSeconds: 60,
  maxAccuracyMeters: 100,
  maxSpeedKmh: 160,
};
const T0 = Date.UTC(2026, 11, 1, 1, 0, 0);
const ORIGIN: LatLng = { lat: 10.772, lng: 106.698 };
let idSeq = 0;

function pt(tSec: number, p: LatLng, extra: Partial<RawGpsPoint> = {}): RawGpsPoint {
  idSeq++;
  return {
    id: String(idSeq).padStart(6, '0'),
    lat: p.lat,
    lng: p.lng,
    speedKmh: null,
    heading: null,
    accuracy: 5,
    altitude: null,
    recordedAt: new Date(T0 + tSec * 1000),
    ...extra,
  };
}

/** `n` points heading east, `stepSec` apart, `stepM` metres apart (36 km/h by default). */
function track(n: number, opts: { t0?: number; from?: LatLng; stepSec?: number; stepM?: number } = {}) {
  const { t0 = 0, from = ORIGIN, stepSec = 10, stepM = 100 } = opts;
  return Array.from({ length: n }, (_, i) => pt(t0 + i * stepSec, destination(from, 90, i * stepM)));
}

describe('classifyPoints / processJourney: cleaning', () => {
  it('sorts out-of-order input by recorded time', () => {
    const pts = track(10);
    const shuffled = [pts[5], pts[0], pts[9], pts[2], pts[7], pts[1], pts[8], pts[3], pts[6], pts[4]];
    const r = processJourney(shuffled, CFG);
    expect(r.points.map((p) => p.id)).toEqual(pts.map((p) => p.id));
    expect(r.summary.startTime).toBe(pts[0].recordedAt.toISOString());
    expect(r.summary.endTime).toBe(pts[9].recordedAt.toISOString());
    expect(r.summary.distanceMeters).toBeCloseTo(900, 0);
  });

  it('flags duplicates (same timestamp, or same timestamp+position)', () => {
    const pts = track(5);
    const exactCopy = { ...pts[2], id: 'dup-exact' };
    const sameTsOtherPlace = pt(30, destination(ORIGIN, 0, 20)); // t=30 == pts[3]
    const { sorted, flags } = classifyPoints([...pts, exactCopy, sameTsOtherPlace], CFG);
    expect(flags.filter((f) => f === 'DUPLICATE')).toHaveLength(2);
    expect(sorted.filter((_, i) => flags[i] === 'VALID')).toHaveLength(5);

    const r = processJourney([...pts, exactCopy, sameTsOtherPlace], CFG);
    expect(r.summary.duplicatePoints).toBe(2);
    expect(r.summary.validPoints).toBe(5);
    expect(r.anomalies.filter((a) => a.flag === 'DUPLICATE')).toHaveLength(2);
  });

  it('flags LOW_ACCURACY points and excludes them from distance', () => {
    const pts = track(6);
    const noisy = pt(25, destination(ORIGIN, 0, 2000), { accuracy: 500 });
    const r = processJourney([...pts, noisy], CFG);
    expect(r.summary.lowAccuracyPoints).toBe(1);
    expect(r.summary.validPoints).toBe(6);
    expect(r.anomalies).toEqual([expect.objectContaining({ id: noisy.id, flag: 'LOW_ACCURACY' })]);
    expect(r.summary.distanceMeters).toBeCloseTo(500, 0);
  });

  it('flags invalid coordinates as INVALID (not reported as anomalies)', () => {
    const pts = track(3);
    const r = processJourney([...pts, pt(5, { lat: 0, lng: 0 }), pt(6, { lat: 95, lng: 10 })], CFG);
    expect(r.summary.invalidPoints).toBe(2);
    expect(r.summary.validPoints).toBe(3);
    expect(r.anomalies).toHaveLength(0);
  });

  it('flags a single GPS jump as OUTLIER and ignores it for distance', () => {
    const pts = track(6);
    const jump = pt(25, destination(ORIGIN, 0, 5000)); // 5 km in 5 s
    const r = processJourney([...pts, jump], CFG);
    expect(r.summary.outlierPoints).toBe(1);
    expect(r.anomalies).toEqual([expect.objectContaining({ id: jump.id, flag: 'OUTLIER' })]);
    expect(r.summary.distanceMeters).toBeCloseTo(500, 0);
  });

  it('re-anchors after 3 consecutive outliers (the vehicle really moved)', () => {
    const before = track(5); // t = 0..40
    const far = destination(ORIGIN, 0, 20_000);
    const after = track(5, { t0: 50, from: far }); // t = 50..90, 20 km away
    const { sorted, flags } = classifyPoints([...before, ...after], CFG);
    const byId = new Map(sorted.map((p, i) => [p.id, flags[i]]));
    expect(byId.get(after[0].id)).toBe('OUTLIER');
    expect(byId.get(after[1].id)).toBe('OUTLIER');
    expect(byId.get(after[2].id)).toBe('VALID'); // 3rd consecutive => accepted
    expect(byId.get(after[3].id)).toBe('VALID');
    expect(byId.get(after[4].id)).toBe('VALID');

    const r = processJourney([...before, ...after], CFG);
    expect(r.summary.outlierPoints).toBe(2);
    expect(r.summary.validPoints).toBe(8);
  });
});

describe('processJourney: distance, stops, gaps', () => {
  it('computes total distance of a straight synthetic track', () => {
    const pts = track(11, { stepM: 100 });
    const r = processJourney(pts, CFG);
    const expected = haversineMeters(pts[0], pts[10]);
    expect(expected).toBeCloseTo(1000, 0);
    expect(r.summary.distanceMeters).toBeCloseTo(1000, 0);
    expect(r.summary.totalDistanceMeters).toBeCloseTo(1000, 0);
    expect(r.summary.estimatedDistanceMeters).toBe(0);
    expect(r.summary.durationSeconds).toBe(100);
    expect(r.summary.avgSpeedKmh).toBeCloseTo(36, 0);
    expect(r.points[10].distanceFromStart).toBeCloseTo(1000, 0);
  });

  it('detects a stop >= stopMinSeconds at speed < threshold, but not a short one', () => {
    const moving1 = track(5); // t 0..40
    const stopAt = destination(ORIGIN, 90, 400);
    // long stop: t = 50..200 (150 s) at speed 0
    const longStop = Array.from({ length: 16 }, (_, i) => pt(50 + i * 10, stopAt, { speedKmh: 0 }));
    const moving2 = track(5, { t0: 210, from: destination(stopAt, 90, 100) }).map((p) => ({ ...p, speedKmh: 36 }));
    // short stop: t = 260..300 (40 s)
    const shortAt = destination(stopAt, 90, 600);
    const shortStop = Array.from({ length: 5 }, (_, i) => pt(260 + i * 10, shortAt, { speedKmh: 0 }));
    const tail = track(3, { t0: 310, from: destination(shortAt, 90, 100) }).map((p) => ({ ...p, speedKmh: 36 }));

    const r = processJourney([...moving1, ...longStop, ...moving2, ...shortStop, ...tail], CFG);
    expect(r.stops).toHaveLength(1);
    expect(r.stops[0].durationSeconds).toBe(150);
    expect(r.stops[0].lat).toBeCloseTo(stopAt.lat, 6);
    expect(r.stops[0].lng).toBeCloseTo(stopAt.lng, 6);
    expect(r.summary.stopCount).toBe(1);
    expect(r.summary.stoppedSeconds).toBe(150);
    expect(r.geojson.features.filter((f) => f.properties.kind === 'stop')).toHaveLength(1);
  });

  it('detects a signal gap and draws it as an `estimated` GeoJSON feature', () => {
    const a = track(5); // t 0..40
    const b = track(5, { t0: 340, from: destination(ORIGIN, 90, 2000) }); // 300 s later
    const r = processJourney([...a, ...b], CFG);

    expect(r.gaps).toHaveLength(1);
    expect(r.gaps[0].durationSeconds).toBe(300);
    expect(r.summary.gapCount).toBe(1);
    expect(r.summary.signalLostSeconds).toBe(300);
    expect(r.summary.estimatedDistanceMeters).toBeCloseTo(1600, 0);
    expect(r.summary.distanceMeters).toBeCloseTo(800, 0);
    expect(r.summary.totalDistanceMeters).toBeCloseTo(2400, 0);

    const estimated = r.geojson.features.filter((f) => f.properties.kind === 'estimated');
    expect(estimated).toHaveLength(1);
    expect(estimated[0].geometry).toEqual({
      type: 'LineString',
      coordinates: [
        [a[4].lng, a[4].lat],
        [b[0].lng, b[0].lat],
      ],
    });
    const actual = r.geojson.features.filter((f) => f.properties.kind === 'actual');
    expect(actual).toHaveLength(2);
    expect(r.geojson.features.map((f) => f.properties.kind)).toEqual(expect.arrayContaining(['start', 'end']));
  });

  it('moving + stopped + signal-lost seconds add up to the duration', () => {
    const moving1 = track(5); // 0..40
    const stopAt = destination(ORIGIN, 90, 400);
    const stop = Array.from({ length: 13 }, (_, i) => pt(50 + i * 10, stopAt, { speedKmh: 0 })); // 50..170 = 120 s
    const moving2 = track(5, { t0: 180, from: destination(stopAt, 90, 100) }).map((p) => ({ ...p, speedKmh: 36 })); // 180..220
    const afterGap = track(4, { t0: 400, from: destination(stopAt, 90, 1500) }).map((p) => ({ ...p, speedKmh: 36 })); // 400..430

    const r = processJourney([...moving1, ...stop, ...moving2, ...afterGap], CFG);
    const s = r.summary;
    expect(s.durationSeconds).toBe(430);
    expect(s.stoppedSeconds).toBe(120);
    expect(s.signalLostSeconds).toBe(180);
    expect(s.movingSeconds).toBe(130);
    expect(s.movingSeconds + s.stoppedSeconds + s.signalLostSeconds).toBe(s.durationSeconds);
  });
});

describe('processJourney: output shaping', () => {
  it('down-samples playback points to maxPoints, keeping first and last', () => {
    const pts = track(100);
    const r = processJourney(pts, CFG, { maxPoints: 10 });
    expect(r.points).toHaveLength(10);
    expect(r.display).toEqual({ simplifyToleranceMeters: 0, returnedPoints: 10, downsampled: true });
    expect(r.points[0].id).toBe(pts[0].id);
    expect(r.points[9].id).toBe(pts[99].id);
    // statistics are still computed on every valid point
    expect(r.summary.validPoints).toBe(100);
    expect(r.summary.distanceMeters).toBeCloseTo(9900, 0);
  });

  it('does not down-sample when under the limit', () => {
    const r = processJourney(track(5), CFG, { maxPoints: 10 });
    expect(r.points).toHaveLength(5);
    expect(r.display.downsampled).toBe(false);
  });

  it('simplifies only the drawn line, not the playback points', () => {
    const r = processJourney(track(20), CFG, { simplifyToleranceMeters: 5 });
    const line = r.geojson.features.find((f) => f.properties.kind === 'actual')!;
    expect(line.geometry.coordinates).toHaveLength(2);
    expect(line.properties.pointCount).toBe(20);
    expect(r.points).toHaveLength(20);
  });

  it('handles an empty input', () => {
    const r = processJourney([], CFG);
    expect(r.summary.totalPoints).toBe(0);
    expect(r.summary.distanceMeters).toBe(0);
    expect(r.summary.startTime).toBeNull();
    expect(r.geojson.features).toEqual([]);
  });
});
