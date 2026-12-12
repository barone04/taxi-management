import { bearingDeg, destination, haversineMeters, type LatLng } from '../utils/geo';

/** Deterministic PRNG (mulberry32) so seeds are reproducible. */
export function createRng(seed: number) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    between: (min: number, max: number) => min + (max - min) * next(),
    int: (min: number, max: number) => Math.floor(min + (max - min + 1) * next()),
    pick: <T>(arr: readonly T[]) => arr[Math.floor(next() * arr.length)],
    chance: (p: number) => next() < p,
    normal: (mean = 0, sd = 1) => {
      const u = 1 - next();
      const v = next();
      return mean + sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
    },
  };
}
export type Rng = ReturnType<typeof createRng>;

/**
 * Road-like path between two points: a sequence of L-shaped legs with a
 * slight skew, which resembles driving on a street grid (no routing API).
 */
export function roadPath(a: LatLng, b: LatLng, rng: Rng): LatLng[] {
  const legs = rng.int(2, 4);
  const pts: LatLng[] = [a];
  let cur = a;
  for (let i = 1; i <= legs; i++) {
    const f = i / legs;
    const target =
      i === legs
        ? b
        : {
            lat: a.lat + (b.lat - a.lat) * f + rng.between(-0.003, 0.003),
            lng: a.lng + (b.lng - a.lng) * f + rng.between(-0.003, 0.003),
          };
    const skew = rng.between(-0.0006, 0.0006);
    const corner =
      (i + (rng.chance(0.5) ? 1 : 0)) % 2
        ? { lat: target.lat + skew, lng: cur.lng - skew }
        : { lat: cur.lat - skew, lng: target.lng + skew };
    pts.push(corner, target);
    cur = target;
  }
  return pts;
}

export interface SimPoint {
  lat: number;
  lng: number;
  speedKmh: number;
  heading: number;
  accuracy: number;
  altitude: number;
  recordedAt: Date;
}

export interface DriveOptions {
  intervalSec?: number;
  /** Probability that the drive contains one signal-loss gap. */
  gapChance?: number;
  /** Probability of one long stop (>= 2 min) e.g. waiting for a passenger. */
  longStopChance?: number;
  anomalies?: boolean;
  maxSpeedKmh?: number;
}

/** Simulate driving along a path, emitting a GPS fix every `intervalSec`. */
export function simulateDrive(path: LatLng[], start: Date, rng: Rng, opts: DriveOptions = {}) {
  const dt = opts.intervalSec ?? 5;
  const seg: number[] = [0];
  for (let i = 1; i < path.length; i++) seg.push(seg[i - 1] + haversineMeters(path[i - 1], path[i]));
  const total = seg[seg.length - 1];

  const at = (s: number) => {
    let i = 1;
    while (i < seg.length - 1 && seg[i] < s) i++;
    const a = path[i - 1];
    const b = path[i];
    const len = seg[i] - seg[i - 1] || 1;
    const f = Math.min(1, Math.max(0, (s - seg[i - 1]) / len));
    return { pos: { lat: a.lat + (b.lat - a.lat) * f, lng: a.lng + (b.lng - a.lng) * f }, heading: bearingDeg(a, b) };
  };

  const points: SimPoint[] = [];
  let s = 0;
  let v = rng.between(15, 30);
  let t = start.getTime();
  let stopLeft = 0;
  let nextLight = rng.between(300, 900);
  const longStopAt = rng.chance(opts.longStopChance ?? 0.3) ? total * rng.between(0.2, 0.7) : Infinity;
  let longStopDone = false;
  const maxV = opts.maxSpeedKmh ?? 55;

  const est = total / (25 / 3.6);
  const hasGap = rng.chance(opts.gapChance ?? 0.12);
  const gapStart = hasGap ? t + est * rng.between(0.25, 0.65) * 1000 : Infinity;
  const gapEnd = gapStart + rng.between(90, 240) * 1000;
  let alt = rng.between(4, 12);

  for (let guard = 0; guard < 20000; guard++) {
    if (stopLeft > 0) {
      v = 0;
      stopLeft -= dt;
    } else if (s >= longStopAt && !longStopDone) {
      longStopDone = true;
      stopLeft = rng.between(130, 300);
      v = 0;
    } else if (s >= nextLight) {
      stopLeft = rng.between(15, 75);
      nextLight += rng.between(400, 1200);
      v = 0;
    } else {
      v = Math.min(maxV, Math.max(8, (v || 12) + rng.normal(1, 4)));
      s = Math.min(total, s + (v / 3.6) * dt);
    }
    const { pos, heading } = at(s);
    alt = Math.min(20, Math.max(1, alt + rng.normal(0, 0.3)));
    if (!(t >= gapStart && t <= gapEnd)) {
      let p = destination(pos, rng.between(0, 360), Math.abs(rng.normal(0, 3)));
      let accuracy = rng.between(3, 12);
      if (opts.anomalies !== false && rng.chance(0.004)) accuracy = rng.between(150, 300); // poor fix
      if (opts.anomalies !== false && rng.chance(0.002)) p = destination(pos, rng.between(0, 360), rng.between(600, 1200)); // jump
      points.push({
        lat: Math.round(p.lat * 1e7) / 1e7,
        lng: Math.round(p.lng * 1e7) / 1e7,
        speedKmh: Math.round(Math.max(0, v + (v > 0 ? rng.normal(0, 1) : 0)) * 10) / 10,
        heading: Math.round(heading * 10) / 10 % 360,
        accuracy: Math.round(accuracy * 10) / 10,
        altitude: Math.round(alt * 10) / 10,
        recordedAt: new Date(t),
      });
    }
    if (s >= total && stopLeft <= 0) break;
    t += dt * 1000;
  }
  return { points, end: new Date(t), distanceMeters: total };
}
