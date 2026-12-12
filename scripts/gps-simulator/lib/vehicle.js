// One simulated taxi: movement model, GPS device behaviour (noise, signal loss,
// late / buffered delivery) and the trip life-cycle through the real API.

import { ApiError, sendGpsBatch } from './api.js';
import { Route, bearingDeg, destination, haversineMeters, nearestPlace, pickPlace, roadPath, round } from './geo.js';
import { log, stats } from './log.js';

const MAX_BATCH = 1000;
const STOP_REASON = 'Simulator dừng';
const CUSTOMERS = [
  'Nguyễn Văn An', 'Trần Thị Bích', 'Lê Hoàng Long', 'Phạm Minh Châu', 'Hoàng Gia Huy', 'Võ Thị Mai',
  'Đặng Quốc Bảo', 'Bùi Thanh Hà', 'Đỗ Đức Thịnh', 'Huỳnh Ngọc Lan', 'Phan Anh Tuấn', 'Ngô Thu Trang',
];

const kmh = (v) => round(v, 1);

export class VehicleSim {
  /**
   * @param {object} o
   * @param {object} o.cfg       simulator config
   * @param {object} o.rng       PRNG
   * @param {object} o.vehicle   vehicle from GET /api/vehicles
   * @param {object} o.device    {id, deviceCode}
   * @param {string} o.apiKey    device API key (memory only, never logged)
   * @param {object} o.start     {lat,lng} start position
   * @param {object} o.admin     admin Session (key rotation)
   * @param {object} o.ops       Session used for trip operations
   */
  constructor({ cfg, rng, vehicle, device, apiKey, start, admin, ops }) {
    this.cfg = cfg;
    this.rng = rng;
    this.vehicle = vehicle;
    this.device = device;
    this.admin = admin;
    this.ops = ops;
    this.tag = vehicle.licensePlate ?? vehicle.vehicleCode;
    Object.defineProperty(this, 'apiKey', { value: apiKey, writable: true, enumerable: false }); // keep out of dumps

    this.short = cfg.shortTrips;
    this.pos = { ...start };
    this.heading = rng.between(0, 360);
    this.speed = 0;
    this.cruiseSpeed = rng.between(22, 48);
    this.alt = rng.between(4, 12);
    this.route = null;
    this.s = 0;
    this.stopLeft = 0;
    this.stopKind = null;
    this.nextLightAt = Infinity;
    this.longStopAt = Infinity;

    this.signalLostUntil = 0;
    this.signalLostSince = 0;
    this.droppedInLoss = 0;
    this.withheld = []; // {point, releaseAt}
    this.outbox = []; // {point, late}
    this.backoffUntil = 0;
    this.backoffMs = 0;
    this.lastRotateAt = 0;

    this.tripsEnabled = cfg.createTrips && Boolean(vehicle.currentDriver);
    this.trip = null; // {id, code, status, stage, createdBySim, startedBySim, pickup, dropoff}
    this.pendingOp = null;
    this.opFailures = 0;
    this.nextTripAt = Date.now() + (this.short ? rng.between(2, 6) : rng.between(10, 60)) * 1000;
    this.retryOpAt = 0;
  }

  // ---------------------------------------------------------------- movement

  driveTo(target, { longStops = true } = {}) {
    this.route = new Route(haversineMeters(this.pos, target) < 5 ? [this.pos] : roadPath(this.pos, target, this.rng));
    this.s = 0;
    // short-trip test mode: no traffic lights on trips so a full cycle fits in ~1 minute
    this.nextLightAt = this.short && this.trip ? Infinity : this.rng.between(250, 900);
    const allowLong = longStops && !this.short && this.route.length > 1500;
    this.longStopAt = allowLong && this.rng.chance(0.25) ? this.route.length * this.rng.between(0.2, 0.7) : Infinity;
  }

  get arrived() {
    return !this.route || (this.s >= this.route.length && this.stopLeft <= 0);
  }

  stop(kind, seconds) {
    this.stopKind = kind;
    this.stopLeft = seconds;
    this.speed = 0;
  }

  step(dt) {
    const { rng } = this;
    if (this.stopLeft > 0) {
      this.speed = 0;
      this.stopLeft -= dt;
      if (this.stopLeft <= 0) this.stopKind = null;
      return;
    }
    if (!this.route || this.s >= this.route.length) {
      this.speed = 0;
      return;
    }
    if (this.s >= this.longStopAt) {
      this.longStopAt = Infinity;
      this.stop('long', rng.between(130, 300)); // e.g. waiting / traffic jam > 2 min
      return;
    }
    if (this.s >= this.nextLightAt) {
      this.nextLightAt = this.s + rng.between(400, 1200);
      this.stop('light', this.short ? rng.between(5, 15) : rng.between(15, 75));
      return;
    }
    // speed: mean-reverting random walk towards a per-leg cruising speed, clamped to ~10-55 km/h
    // (scaled by dt so the behaviour does not depend on the send interval)
    if (!this.speed) this.speed = rng.between(8, 14); // pulling away after a stop
    if (rng.chance(Math.min(1, dt / 60))) this.cruiseSpeed = rng.between(22, 48); // traffic changes
    const pull = Math.min(1, 0.06 * dt) * (this.cruiseSpeed - this.speed);
    this.speed = Math.min(55, Math.max(10, this.speed + pull + rng.normal(0, 1.8 * Math.sqrt(dt))));
    const remaining = this.route.length - this.s;
    if (remaining < 80) this.speed = Math.min(this.speed, rng.between(10, 18));
    const prev = this.pos;
    this.s = Math.min(this.route.length, this.s + (this.speed / 3.6) * dt);
    const { pos } = this.route.at(this.s);
    if (haversineMeters(prev, pos) > 1) this.heading = bearingDeg(prev, pos);
    this.pos = pos;
  }

  makeFix(now) {
    const { rng } = this;
    this.alt = Math.min(20, Math.max(1, this.alt + rng.normal(0, 0.3)));
    const p = destination(this.pos, rng.between(0, 360), Math.abs(rng.normal(0, 3))); // small GPS noise
    const speed = this.speed > 0 ? Math.max(0, this.speed + rng.normal(0, 1)) : 0;
    return {
      latitude: round(p.lat, 7),
      longitude: round(p.lng, 7),
      speed: kmh(speed),
      heading: round(this.heading, 1) % 360,
      altitude: round(this.alt, 1),
      accuracy: round(rng.between(3, 15), 1),
      recordedAt: new Date(now).toISOString(),
    };
  }

  // ------------------------------------------------------------------- tick

  async tick(now, dt) {
    this.step(dt);
    const fix = this.makeFix(now);
    stats.generated++;

    // signal loss: fixes are dropped (real gap), nothing is transmitted
    if (this.signalLostUntil) {
      if (now < this.signalLostUntil) {
        stats.dropped++;
        this.droppedInLoss++;
        return this.afterTick(now);
      }
      log(this.tag, 'signal.restored', { gapSec: Math.round((now - this.signalLostSince) / 1000), dropped: this.droppedInLoss });
      this.signalLostUntil = 0;
      this.droppedInLoss = 0;
    } else if (this.rng.chance(this.cfg.signalLossRate)) {
      const sec = Math.round(this.rng.between(60, 180));
      this.signalLostSince = now;
      this.signalLostUntil = now + sec * 1000;
      this.droppedInLoss = 1;
      stats.dropped++;
      log(this.tag, 'signal.lost', { forSec: sec, speed: kmh(this.speed) });
      return this.afterTick(now);
    }

    // late data: withhold this fix and deliver it in a later batch (out of order)
    if (this.rng.chance(this.cfg.lateRate)) {
      this.withheld.push({ point: fix, releaseAt: now + this.cfg.interval * this.rng.int(2, 6) });
    } else {
      this.outbox.push({ point: fix, late: false });
    }
    // before completing a trip, deliver everything so the server-side distance is complete
    const flushAll = this.trip?.stage === 'on_trip' && this.arrived;
    this.releaseWithheld(now, flushAll);
    await this.send(now);
    return this.afterTick(now);
  }

  releaseWithheld(now, all = false) {
    if (!this.withheld.length) return;
    const due = this.withheld.filter((w) => all || w.releaseAt <= now);
    if (!due.length) return;
    this.withheld = this.withheld.filter((w) => !due.includes(w));
    for (const w of due) this.outbox.push({ point: w.point, late: true });
  }

  async send(now, { force = false } = {}) {
    if (!this.outbox.length || (!force && now < this.backoffUntil)) return;
    if (this.outbox.length > MAX_BATCH * 2) {
      const drop = this.outbox.length - MAX_BATCH * 2;
      this.outbox.splice(0, drop);
      stats.dropped += drop;
    }
    const batch = this.outbox.slice(0, MAX_BATCH);
    try {
      const { data } = await sendGpsBatch(this.cfg.apiUrl, this.apiKey, batch.map((b) => b.point));
      this.outbox.splice(0, batch.length);
      stats.batches++;
      stats.sent += batch.length;
      stats.accepted += data.accepted ?? 0;
      stats.duplicates += data.duplicates ?? 0;
      stats.rejected += data.rejected?.length ?? 0;
      if (this.backoffMs) log(this.tag, 'gps.recovered', { sent: batch.length });
      this.backoffMs = 0;
      this.backoffUntil = 0;
      const late = batch.filter((b) => b.late);
      if (late.length) {
        stats.late += late.length;
        const oldest = Math.min(...late.map((b) => Date.parse(b.point.recordedAt)));
        log(this.tag, 'late.sent', {
          late: late.length,
          batch: batch.length,
          oldestAgeSec: Math.round((Date.now() - oldest) / 1000),
          accepted: data.accepted,
          duplicates: data.duplicates,
        });
      }
      if (data.rejected?.length) {
        log(this.tag, 'gps.rejected', { count: data.rejected.length, reasons: [...new Set(data.rejected.map((r) => r.reason))].join(',') });
      }
    } catch (err) {
      stats.errors++;
      const status = err instanceof ApiError ? err.status : 0;
      if (status === 401 || status === 403) {
        log(this.tag, 'gps.error', { status, code: err.code, action: 'rotate-key' });
        await this.rotateKey();
      } else if (status === 0 || status === 429 || status >= 500) {
        this.backoffMs = Math.min(60_000, this.backoffMs ? this.backoffMs * 2 : this.cfg.interval);
        this.backoffUntil = now + this.backoffMs;
        log(this.tag, 'gps.error', { status, code: err.code, buffered: this.outbox.length, backoffMs: this.backoffMs });
      } else {
        this.outbox.splice(0, batch.length); // payload problem: retrying will not help
        stats.dropped += batch.length;
        log(this.tag, 'gps.error', { status, code: err.code, droppedBatch: batch.length, msg: err.message });
      }
    }
  }

  async rotateKey() {
    if (Date.now() - this.lastRotateAt < 60_000) return;
    this.lastRotateAt = Date.now();
    try {
      const r = await this.admin.post(`/api/gps-devices/${this.device.id}/rotate-key`, {}, { retries: 2 });
      this.apiKey = r.data.apiKey;
      log(this.tag, 'device.key-rotated', { device: this.device.deviceCode });
    } catch (err) {
      log(this.tag, 'device.rotate-failed', { device: this.device.deviceCode, status: err.status, msg: err.message });
    }
  }

  // ------------------------------------------------------------------ trips

  afterTick(now) {
    if (this.pendingOp) return;
    const t = this.trip;
    if (!this.tripsEnabled || (!t && now < this.nextTripAt) || now < this.retryOpAt) {
      if (!t) this.cruise();
      return;
    }
    if (!t) return this.runOp('request', () => this.requestTrip());
    if (t.stage === 'to_pickup' && this.arrived) {
      t.stage = 'boarding';
      this.stop('boarding', this.short ? this.rng.between(2, 5) : this.rng.between(20, 60));
      return;
    }
    if (t.stage === 'boarding' && this.stopLeft <= 0) return this.runOp('start', () => this.startTrip());
    if (t.stage === 'on_trip' && this.arrived) return this.runOp('complete', () => this.completeTrip());
  }

  /** Free cruising between landmarks with occasional idle stops. */
  cruise() {
    if (!this.arrived) return;
    if (this.route && this.rng.chance(0.3) && this.stopKind !== 'idle') {
      this.stop('idle', this.short ? this.rng.between(3, 8) : this.rng.between(30, 150));
      this.route = null;
      return;
    }
    const place = pickPlace(this.rng, this.pos, 800, 5000);
    this.driveTo(place);
  }

  runOp(name, fn) {
    this.pendingOp = (async () => {
      try {
        await fn();
        this.opFailures = 0;
      } catch (err) {
        stats.errors++;
        this.opFailures++;
        log(this.tag, 'trip.error', { op: name, trip: this.trip?.code, status: err.status, code: err.code, msg: err.message });
        if (this.opFailures >= 3) await this.giveUpTrips(`${name} thất bại ${this.opFailures} lần`);
        else this.retryOpAt = Date.now() + 15_000;
      } finally {
        this.pendingOp = null;
      }
    })();
  }

  async giveUpTrips(reason) {
    const t = this.trip;
    if (t?.createdBySim && t.stage !== 'on_trip') {
      await this.ops.post(`/api/trips/${t.id}/cancel`, { reason: STOP_REASON }).catch(() => {});
    }
    this.tripsEnabled = false;
    if (!t || t.stage !== 'on_trip' || !t.startedBySim) this.trip = null;
    log(this.tag, 'trip.disabled', { reason });
  }

  tripFromDto(dto, extra) {
    return {
      id: dto.id,
      code: dto.tripCode,
      status: dto.status,
      pickup: dto.pickupLocation ?? null,
      dropoff: dto.dropoffLocation ?? null,
      pickupAddress: dto.pickupAddress,
      dropoffAddress: dto.dropoffAddress,
      ...extra,
    };
  }

  async findActiveTrip() {
    const r = await this.ops.get(`/api/trips?vehicleId=${this.vehicle.id}&status=ASSIGNED,IN_PROGRESS&pageSize=5`);
    return r.data?.[0] ?? null;
  }

  /** Continue a trip that already existed for this vehicle (ASSIGNED / IN_PROGRESS). */
  adopt(dto) {
    const inProgress = dto.status === 'IN_PROGRESS';
    this.trip = this.tripFromDto(dto, { createdBySim: false, startedBySim: false, stage: inProgress ? 'on_trip' : 'to_pickup' });
    const target = inProgress ? this.trip.dropoff : this.trip.pickup;
    this.driveTo(target ?? (inProgress ? pickPlace(this.rng, this.pos, 1500, 5000) : this.pos), { longStops: false });
    log(this.tag, 'trip.adopted', { trip: dto.tripCode, status: dto.status, to: inProgress ? dto.dropoffAddress : dto.pickupAddress });
  }

  planTrip() {
    const { rng } = this;
    if (this.short) {
      const label = (p) => {
        const n = nearestPlace(p);
        return n.distance < 150 ? n.place.name : `Gần ${n.place.name}`;
      };
      const pickup = { ...this.pos };
      const dropoff = destination(pickup, rng.between(0, 360), rng.between(250, 450));
      return { pickup, dropoff, pickupAddress: label(pickup), dropoffAddress: label(dropoff) };
    }
    const p = pickPlace(rng, this.pos, 300, 4000);
    const d = pickPlace(rng, p, 1500, 9000, [p.name]);
    return { pickup: { lat: p.lat, lng: p.lng }, dropoff: { lat: d.lat, lng: d.lng }, pickupAddress: p.name, dropoffAddress: d.name };
  }

  async requestTrip() {
    const existing = await this.findActiveTrip();
    if (existing) return this.adopt(existing);

    const plan = this.planTrip();
    const round5 = (p) => ({ lat: round(p.lat, 6), lng: round(p.lng, 6) });
    const created = await this.ops.post('/api/trips', {
      customerName: this.rng.pick(CUSTOMERS),
      customerPhone: `09${this.rng.int(10_000_000, 99_999_999)}`,
      pickupAddress: plan.pickupAddress,
      dropoffAddress: plan.dropoffAddress,
      pickupLocation: round5(plan.pickup),
      dropoffLocation: round5(plan.dropoff),
      notes: 'Tạo bởi GPS simulator',
    });
    const dto = created.data;
    try {
      const assigned = await this.ops.post(`/api/trips/${dto.id}/assign`, { vehicleId: this.vehicle.id });
      this.trip = this.tripFromDto(assigned.data, { createdBySim: true, startedBySim: false, stage: 'to_pickup' });
    } catch (err) {
      if (!(err instanceof ApiError) || err.status < 400 || err.status >= 500) throw err;
      // vehicle / driver busy (409) or not assignable (422): drop our trip, adopt the existing one if any
      await this.ops.post(`/api/trips/${dto.id}/cancel`, { reason: 'Simulator: không phân công được xe' }).catch(() => {});
      log(this.tag, 'trip.assign-conflict', { trip: dto.tripCode, status: err.status, msg: err.message });
      const busy = await this.findActiveTrip();
      if (busy) return this.adopt(busy);
      return this.giveUpTrips(err.message);
    }
    this.driveTo(plan.pickup, { longStops: false });
    log(this.tag, 'trip.assigned', {
      trip: this.trip.code,
      driver: this.vehicle.currentDriver?.driverCode,
      pickup: plan.pickupAddress,
      dropoff: plan.dropoffAddress,
      toPickupM: Math.round(this.route.length),
    });
  }

  async startTrip() {
    const t = this.trip;
    try {
      await this.ops.post(`/api/trips/${t.id}/start`, {});
    } catch (err) {
      if (!(err instanceof ApiError) || err.status !== 422) throw err;
      const cur = (await this.ops.get(`/api/trips/${t.id}`)).data;
      if (cur?.status !== 'IN_PROGRESS') {
        log(this.tag, 'trip.dropped', { trip: t.code, status: cur?.status });
        this.trip = null;
        this.nextTripAt = Date.now() + 30_000;
        return;
      }
    }
    t.stage = 'on_trip';
    t.startedBySim = true;
    stats.tripsStarted++;
    const target = t.dropoff ?? pickPlace(this.rng, this.pos, 1500, 5000);
    this.driveTo(target, { longStops: true });
    log(this.tag, 'trip.started', { trip: t.code, from: t.pickupAddress, to: t.dropoffAddress, routeM: Math.round(this.route.length) });
  }

  async completeTrip() {
    const t = this.trip;
    let r;
    try {
      r = await this.ops.post(`/api/trips/${t.id}/complete`, {});
    } catch (err) {
      if (!(err instanceof ApiError) || err.status !== 422) throw err;
      const cur = (await this.ops.get(`/api/trips/${t.id}`)).data;
      log(this.tag, 'trip.dropped', { trip: t.code, status: cur?.status });
      this.trip = null;
      this.nextTripAt = Date.now() + 30_000;
      return;
    }
    const d = r.data;
    stats.tripsCompleted++;
    log(this.tag, 'trip.completed', {
      trip: d.tripCode,
      distanceKm: d.distanceMeters != null ? round(d.distanceMeters / 1000, 2) : null,
      durationSec: d.durationSeconds,
      fare: d.fareAmount,
    });
    this.trip = null;
    this.route = null;
    this.stop('idle', this.short ? this.rng.between(2, 5) : this.rng.between(30, 120));
    this.nextTripAt = Date.now() + (this.short ? this.rng.between(5, 10) : this.rng.between(60, 300)) * 1000;
  }

  // --------------------------------------------------------------- shutdown

  /** Deliver everything still buffered (one final batch). */
  async flush() {
    this.releaseWithheld(Date.now(), true);
    if (this.outbox.length) await this.send(Date.now(), { force: true });
  }

  /** Complete / cancel the trip this simulator is responsible for. */
  async finalizeTrip() {
    if (this.pendingOp) await this.pendingOp;
    const t = this.trip;
    if (!t) return;
    try {
      if (t.stage === 'on_trip' && t.startedBySim) {
        if (this.cfg.exitTripAction === 'complete') {
          const d = (await this.ops.post(`/api/trips/${t.id}/complete`, { notes: STOP_REASON })).data;
          stats.tripsCompleted++;
          log(this.tag, 'trip.completed', {
            trip: d.tripCode,
            distanceKm: d.distanceMeters != null ? round(d.distanceMeters / 1000, 2) : null,
            durationSec: d.durationSeconds,
            fare: d.fareAmount,
            onExit: true,
          });
        } else {
          await this.ops.post(`/api/trips/${t.id}/cancel`, { reason: STOP_REASON });
          stats.tripsCancelled++;
          log(this.tag, 'trip.cancelled', { trip: t.code, reason: STOP_REASON });
        }
      } else if (t.createdBySim && t.stage !== 'on_trip') {
        await this.ops.post(`/api/trips/${t.id}/cancel`, { reason: STOP_REASON });
        stats.tripsCancelled++;
        log(this.tag, 'trip.cancelled', { trip: t.code, reason: STOP_REASON });
      } else {
        log(this.tag, 'trip.left', { trip: t.code, status: t.stage === 'on_trip' ? 'IN_PROGRESS' : 'ASSIGNED', note: 'không do simulator bắt đầu' });
      }
      this.trip = null;
    } catch (err) {
      stats.errors++;
      log(this.tag, 'trip.finalize-failed', { trip: t.code, status: err.status, msg: err.message });
    }
  }
}
