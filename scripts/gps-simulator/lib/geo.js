// Geo helpers, PRNG and road-like path generator (ported from the backend's
// database/route-generator.ts and utils/geo.ts so the simulator stays standalone).

const EARTH_RADIUS_M = 6_371_008.8;
const toRad = (d) => (d * Math.PI) / 180;
const toDeg = (r) => (r * 180) / Math.PI;

/** Great-circle distance in metres (Haversine). */
export function haversineMeters(a, b) {
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(s)));
}

/** Initial bearing from a to b in degrees [0, 360). */
export function bearingDeg(a, b) {
  const y = Math.sin(toRad(b.lng - a.lng)) * Math.cos(toRad(b.lat));
  const x =
    Math.cos(toRad(a.lat)) * Math.sin(toRad(b.lat)) -
    Math.sin(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.cos(toRad(b.lng - a.lng));
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

/** Destination point given start, bearing (deg) and distance (m). */
export function destination(a, bearing, distanceM) {
  const d = distanceM / EARTH_RADIUS_M;
  const t = toRad(bearing);
  const p1 = toRad(a.lat);
  const l1 = toRad(a.lng);
  const p2 = Math.asin(Math.sin(p1) * Math.cos(d) + Math.cos(p1) * Math.sin(d) * Math.cos(t));
  const l2 = l1 + Math.atan2(Math.sin(t) * Math.sin(d) * Math.cos(p1), Math.cos(d) - Math.sin(p1) * Math.sin(p2));
  return { lat: toDeg(p2), lng: ((toDeg(l2) + 540) % 360) - 180 };
}

/** Deterministic PRNG (mulberry32) so runs can be reproduced with SIM_SEED. */
export function createRng(seed) {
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
    between: (min, max) => min + (max - min) * next(),
    int: (min, max) => Math.floor(min + (max - min + 1) * next()),
    pick: (arr) => arr[Math.floor(next() * arr.length)],
    chance: (p) => next() < p,
    normal: (mean = 0, sd = 1) => {
      const u = 1 - next();
      const v = next();
      return mean + sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
    },
    shuffle: (arr) => {
      const out = [...arr];
      for (let i = out.length - 1; i > 0; i--) {
        const j = Math.floor(next() * (i + 1));
        [out[i], out[j]] = [out[j], out[i]];
      }
      return out;
    },
  };
}

/**
 * Road-like path between two points: a sequence of L-shaped legs with a slight
 * skew, which resembles driving on a street grid (no routing API needed).
 */
export function roadPath(a, b, rng) {
  // Offsets are scaled with the trip length so short hops do not zig-zag (the
  // backend generator's fixed ±0.003° is kept for trips longer than ~2 km).
  const span = Math.hypot(b.lat - a.lat, b.lng - a.lng);
  const jitter = Math.min(0.003, span * 0.15);
  const skewMax = Math.min(0.0006, span * 0.05);
  const legs = span < 0.01 ? rng.int(1, 2) : rng.int(2, 4);
  const pts = [a];
  let cur = a;
  for (let i = 1; i <= legs; i++) {
    const f = i / legs;
    const target =
      i === legs
        ? b
        : {
            lat: a.lat + (b.lat - a.lat) * f + rng.between(-jitter, jitter),
            lng: a.lng + (b.lng - a.lng) * f + rng.between(-jitter, jitter),
          };
    const skew = rng.between(-skewMax, skewMax);
    const corner =
      (i + (rng.chance(0.5) ? 1 : 0)) % 2
        ? { lat: target.lat + skew, lng: cur.lng - skew }
        : { lat: cur.lat - skew, lng: target.lng + skew };
    pts.push(corner, target);
    cur = target;
  }
  return pts;
}

/** A path with cumulative distances so a vehicle can be placed at any distance along it. */
export class Route {
  constructor(points) {
    this.points = points;
    this.cum = [0];
    for (let i = 1; i < points.length; i++) this.cum.push(this.cum[i - 1] + haversineMeters(points[i - 1], points[i]));
    this.length = this.cum[this.cum.length - 1];
  }

  /** Position and travel bearing at distance s (metres) along the route. */
  at(s) {
    const { points, cum } = this;
    if (points.length === 1) return { pos: points[0], heading: null };
    let i = 1;
    while (i < cum.length - 1 && cum[i] < s) i++;
    const a = points[i - 1];
    const b = points[i];
    const len = cum[i] - cum[i - 1] || 1;
    const f = Math.min(1, Math.max(0, (s - cum[i - 1]) / len));
    return { pos: { lat: a.lat + (b.lat - a.lat) * f, lng: a.lng + (b.lng - a.lng) * f }, heading: bearingDeg(a, b) };
  }
}

// Bounding box of Ho Chi Minh City used to accept a vehicle's last known position as start point.
export const HCMC_BBOX = { minLat: 10.6, maxLat: 11.0, minLng: 106.5, maxLng: 106.9 };
export const inHcmc = (p) =>
  p && p.lat >= HCMC_BBOX.minLat && p.lat <= HCMC_BBOX.maxLat && p.lng >= HCMC_BBOX.minLng && p.lng <= HCMC_BBOX.maxLng;

export const HCMC_PLACES = [
  { name: 'Chợ Bến Thành, Quận 1', lat: 10.77253, lng: 106.69798 },
  { name: 'Sân bay Tân Sơn Nhất, Tân Bình', lat: 10.81588, lng: 106.66431 },
  { name: 'Landmark 81, Bình Thạnh', lat: 10.79509, lng: 106.72181 },
  { name: 'Phố đi bộ Nguyễn Huệ, Quận 1', lat: 10.77434, lng: 106.70362 },
  { name: 'Bệnh viện Chợ Rẫy, Quận 5', lat: 10.75781, lng: 106.65952 },
  { name: 'Đại học Bách Khoa, Quận 10', lat: 10.77296, lng: 106.65777 },
  { name: 'Crescent Mall, Quận 7', lat: 10.72872, lng: 106.71862 },
  { name: 'Thảo Cầm Viên, Quận 1', lat: 10.78753, lng: 106.70536 },
  { name: 'Bến xe Miền Đông, Bình Thạnh', lat: 10.81582, lng: 106.71153 },
  { name: 'Bến xe Miền Tây, Bình Tân', lat: 10.74066, lng: 106.61886 },
  { name: 'Chợ Bình Tây, Quận 6', lat: 10.74981, lng: 106.65085 },
  { name: 'Nhà thờ Đức Bà, Quận 1', lat: 10.77978, lng: 106.69903 },
  { name: 'Dinh Độc Lập, Quận 1', lat: 10.77697, lng: 106.69531 },
  { name: 'AEON Mall Tân Phú', lat: 10.80148, lng: 106.61771 },
  { name: 'Vincom Mega Mall Thảo Điền, TP Thủ Đức', lat: 10.80211, lng: 106.74032 },
  { name: 'Công viên Gia Định, Gò Vấp', lat: 10.81345, lng: 106.67845 },
  { name: 'Công viên Đầm Sen, Quận 11', lat: 10.76671, lng: 106.63966 },
  { name: 'SC VivoCity, Quận 7', lat: 10.72989, lng: 106.70392 },
  { name: 'Ga Sài Gòn, Quận 3', lat: 10.78216, lng: 106.67741 },
  { name: 'Bitexco Financial Tower, Quận 1', lat: 10.77167, lng: 106.70445 },
  { name: 'Chợ Tân Định, Quận 3', lat: 10.79005, lng: 106.69039 },
  { name: 'Bệnh viện Từ Dũ, Quận 1', lat: 10.76866, lng: 106.68597 },
  { name: 'Đại học Quốc gia (Làng Đại học), TP Thủ Đức', lat: 10.87013, lng: 106.80322 },
  { name: 'Khu đô thị Sala, TP Thủ Đức', lat: 10.77175, lng: 106.72374 },
  { name: 'Chợ Phạm Văn Hai, Tân Bình', lat: 10.78717, lng: 106.65866 },
  { name: 'Lotte Mart Gò Vấp', lat: 10.83811, lng: 106.67113 },
  { name: 'Phú Mỹ Hưng, Quận 7', lat: 10.72936, lng: 106.72197 },
  { name: 'Cầu Ánh Sao, Quận 7', lat: 10.72386, lng: 106.71733 },
  { name: 'Bệnh viện Nhân dân 115, Quận 10', lat: 10.77577, lng: 106.66753 },
  { name: 'Emart Phan Huy Ích, Gò Vấp', lat: 10.83935, lng: 106.64029 },
  { name: 'Giga Mall, TP Thủ Đức', lat: 10.82753, lng: 106.72146 },
  { name: 'Khu Công nghệ cao, TP Thủ Đức', lat: 10.84196, lng: 106.79806 },
];

export function nearestPlace(p, exclude = []) {
  let best = null;
  let bestD = Infinity;
  for (const pl of HCMC_PLACES) {
    if (exclude.includes(pl.name)) continue;
    const d = haversineMeters(p, pl);
    if (d < bestD) {
      best = pl;
      bestD = d;
    }
  }
  return { place: best, distance: bestD };
}

/** Random landmark whose straight-line distance from p is within [minM, maxM] (falls back to any other landmark). */
export function pickPlace(rng, p, minM, maxM, exclude = []) {
  const candidates = HCMC_PLACES.filter((pl) => {
    if (exclude.includes(pl.name)) return false;
    const d = haversineMeters(p, pl);
    return d >= minM && d <= maxM;
  });
  if (candidates.length) return rng.pick(candidates);
  const others = HCMC_PLACES.filter((pl) => !exclude.includes(pl.name) && haversineMeters(p, pl) > 200);
  return rng.pick(others.length ? others : HCMC_PLACES);
}

export const round = (v, digits) => {
  const f = 10 ** digits;
  return Math.round(v * f) / f;
};
