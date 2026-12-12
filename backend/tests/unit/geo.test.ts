import { describe, expect, it } from 'vitest';
import { bearingDeg, destination, haversineMeters, isValidCoordinate, simplifyIndexes } from '../../src/utils/geo';

describe('haversineMeters', () => {
  it('Hanoi -> Ho Chi Minh City is ~1 138 km', () => {
    const d = haversineMeters({ lat: 21.0285, lng: 105.8542 }, { lat: 10.8231, lng: 106.6297 });
    expect(d / 1000).toBeGreaterThan(1130);
    expect(d / 1000).toBeLessThan(1145);
  });

  it('London -> Paris is ~343.5 km', () => {
    const d = haversineMeters({ lat: 51.5074, lng: -0.1278 }, { lat: 48.8566, lng: 2.3522 });
    expect(Math.abs(d - 343_500)).toBeLessThan(2_000);
  });

  it('is zero for identical points and symmetric', () => {
    const a = { lat: 10.77, lng: 106.7 };
    const b = { lat: 10.8, lng: 106.65 };
    expect(haversineMeters(a, a)).toBe(0);
    expect(haversineMeters(a, b)).toBeCloseTo(haversineMeters(b, a), 6);
  });

  it('agrees with destination() for short distances', () => {
    const a = { lat: 10.772, lng: 106.698 };
    const b = destination(a, 45, 1234);
    expect(haversineMeters(a, b)).toBeCloseTo(1234, 3);
  });
});

describe('bearingDeg', () => {
  const o = { lat: 0, lng: 0 };
  it('returns cardinal bearings', () => {
    expect(bearingDeg(o, { lat: 1, lng: 0 })).toBeCloseTo(0, 6);
    expect(bearingDeg(o, { lat: 0, lng: 1 })).toBeCloseTo(90, 6);
    expect(bearingDeg(o, { lat: -1, lng: 0 })).toBeCloseTo(180, 6);
    expect(bearingDeg(o, { lat: 0, lng: -1 })).toBeCloseTo(270, 6);
  });

  it('London -> Paris is ~148 degrees and always within [0, 360)', () => {
    const b = bearingDeg({ lat: 51.5074, lng: -0.1278 }, { lat: 48.8566, lng: 2.3522 });
    expect(b).toBeGreaterThan(146);
    expect(b).toBeLessThan(150);
    for (const to of [{ lat: -5, lng: -5 }, { lat: 5, lng: -5 }, { lat: -5, lng: 5 }]) {
      const v = bearingDeg(o, to);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(360);
    }
  });
});

describe('isValidCoordinate', () => {
  it('accepts normal coordinates and the bounds', () => {
    expect(isValidCoordinate(10.77, 106.7)).toBe(true);
    expect(isValidCoordinate(90, 180)).toBe(true);
    expect(isValidCoordinate(-90, -180)).toBe(true);
  });

  it('rejects out-of-range, non-finite and null island', () => {
    expect(isValidCoordinate(90.0001, 0.1)).toBe(false);
    expect(isValidCoordinate(-91, 10)).toBe(false);
    expect(isValidCoordinate(10, 180.5)).toBe(false);
    expect(isValidCoordinate(10, -181)).toBe(false);
    expect(isValidCoordinate(Number.NaN, 10)).toBe(false);
    expect(isValidCoordinate(10, Number.POSITIVE_INFINITY)).toBe(false);
    expect(isValidCoordinate(0, 0)).toBe(false);
  });
});

describe('simplifyIndexes (Ramer-Douglas-Peucker)', () => {
  const start = { lat: 10.772, lng: 106.698 };
  const line = Array.from({ length: 20 }, (_, i) => destination(start, 90, i * 50));

  it('reduces collinear points to the two endpoints', () => {
    expect(simplifyIndexes(line, 1)).toEqual([0, 19]);
  });

  it('always keeps the endpoints and keeps a significant corner', () => {
    const corner = destination(line[19], 0, 500);
    const pts = [...line, destination(corner, 0, 0), destination(corner, 0, 300)];
    const keep = simplifyIndexes(pts, 5);
    expect(keep[0]).toBe(0);
    expect(keep[keep.length - 1]).toBe(pts.length - 1);
    expect(keep).toContain(19);
    expect(keep.length).toBeLessThan(pts.length);
  });

  it('keeps every point when tolerance is 0 or there are <= 2 points', () => {
    expect(simplifyIndexes(line, 0)).toHaveLength(line.length);
    expect(simplifyIndexes(line.slice(0, 2), 10)).toEqual([0, 1]);
    expect(simplifyIndexes([], 10)).toEqual([]);
  });
});
