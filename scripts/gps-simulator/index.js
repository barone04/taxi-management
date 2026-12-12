#!/usr/bin/env node
// Taxi GPS Simulator: drives N vehicles around Ho Chi Minh City and feeds the
// real ingestion API (device API keys) + the trip API (admin / dispatcher JWT).

import { rawRequest, Session } from './lib/api.js';
import { loadConfig, helpText } from './lib/config.js';
import { HCMC_PLACES, createRng, inHcmc } from './lib/geo.js';
import { log, logSummary, stats } from './lib/log.js';
import { VehicleSim } from './lib/vehicle.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let cfg;
try {
  cfg = loadConfig();
} catch (err) {
  console.error(`Lỗi cấu hình: ${err.message}\n\n${helpText()}`);
  process.exit(2);
}
if (cfg.help) {
  console.log(helpText());
  process.exit(0);
}

const rng = createRng(cfg.seed);
let stopping = false;
let wake = () => {};
const stopped = new Promise((resolve) => {
  wake = resolve;
});

process.on('unhandledRejection', (err) => {
  stats.errors++;
  log('simulator', 'unhandled.error', { msg: err?.message ?? String(err) });
});

async function waitForBackend() {
  const deadline = Date.now() + 120_000;
  for (let i = 0; ; i++) {
    try {
      await rawRequest(cfg.apiUrl, 'GET', '/health', { retries: 0, timeoutMs: 5000 });
      return;
    } catch (err) {
      if (Date.now() > deadline || stopping) throw new Error(`Backend không phản hồi tại ${cfg.apiUrl}: ${err.message}`);
      if (i === 0) log('simulator', 'backend.waiting', { url: cfg.apiUrl });
      await sleep(3000);
    }
  }
}

async function listAll(session, path) {
  const items = [];
  for (let page = 1; page <= 100; page++) {
    const sep = path.includes('?') ? '&' : '?';
    const r = await session.get(`${path}${sep}page=${page}&pageSize=200`);
    items.push(...(r.data ?? []));
    if (!r.meta || page >= r.meta.totalPages) break;
  }
  return items;
}

async function discoverVehicles(admin) {
  const vehicles = await listAll(admin, '/api/vehicles');

  // Attached + ACTIVE devices. sortBy=lastSeenAt works around a server error on the default sort.
  let devices = null;
  try {
    devices = await listAll(admin, '/api/gps-devices?attached=true&status=ACTIVE&sortBy=lastSeenAt');
  } catch (err) {
    log('simulator', 'devices.list-failed', { status: err.status, msg: err.message, fallback: 'vehicle.gpsDevice' });
  }
  const deviceByVehicle = new Map();
  if (devices) {
    for (const d of devices) if (d.vehicle?.id && d.status === 'ACTIVE') deviceByVehicle.set(d.vehicle.id, d);
  } else {
    for (const v of vehicles) if (v.gpsDevice?.status === 'ACTIVE') deviceByVehicle.set(v.id, v.gpsDevice);
  }

  // Last known positions (start each vehicle where the map last saw it)
  const lastPos = new Map();
  try {
    const r = await admin.get('/api/tracking/vehicles');
    for (const t of r.data ?? []) if (t.position) lastPos.set(t.vehicleId, { lat: t.position.lat, lng: t.position.lng });
  } catch {
    /* optional */
  }

  let eligible = vehicles.filter(
    (v) => !v.deactivatedAt && !['MAINTENANCE', 'OFFLINE'].includes(v.status) && deviceByVehicle.has(v.id),
  );
  if (cfg.vehicleCodes.length) {
    eligible = cfg.vehicleCodes
      .map((c) => eligible.find((v) => v.vehicleCode?.toUpperCase() === c || v.licensePlate?.toUpperCase() === c))
      .filter(Boolean);
  } else {
    eligible = rng.shuffle(eligible);
  }
  return {
    total: vehicles.length,
    picked: eligible.slice(0, cfg.vehicles).map((v) => ({ vehicle: v, device: deviceByVehicle.get(v.id), lastPos: lastPos.get(v.id) })),
    eligible: eligible.length,
  };
}

async function runVehicle(sim) {
  let next = Date.now() + rng.between(0, Math.min(cfg.interval, 3000)); // spread the load
  let last = Date.now();
  while (!stopping) {
    const wait = next - Date.now();
    if (wait > 0) await Promise.race([sleep(wait), stopped]);
    if (stopping) break;
    const now = Date.now();
    try {
      await sim.tick(now, (now - last) / 1000);
    } catch (err) {
      stats.errors++;
      log(sim.tag, 'tick.error', { msg: err.message });
    }
    last = now;
    next += cfg.interval;
    if (next < Date.now()) next = Date.now() + cfg.interval; // fell behind: do not burst
  }
}

async function main() {
  log('simulator', 'starting', {
    api: cfg.apiUrl,
    vehicles: cfg.vehicles,
    intervalMs: cfg.interval,
    signalLossRate: cfg.signalLossRate,
    lateRate: cfg.lateRate,
    trips: cfg.createTrips,
    shortTrips: cfg.shortTrips || undefined,
    durationSec: cfg.duration || 'forever',
    seed: cfg.seed,
  });
  await waitForBackend();

  const admin = new Session(cfg.apiUrl, cfg.adminUsername, cfg.adminPassword, 'admin');
  await admin.login();
  let ops = admin;
  if (cfg.dispatcherUsername) {
    ops = new Session(cfg.apiUrl, cfg.dispatcherUsername, cfg.dispatcherPassword, 'dispatcher');
    try {
      await ops.login();
    } catch (err) {
      log('simulator', 'dispatcher.login-failed', { msg: err.message, fallback: cfg.adminUsername });
      ops = admin;
    }
  }
  log('simulator', 'logged-in', { admin: cfg.adminUsername, trips: ops.username });

  const { picked, eligible, total } = await discoverVehicles(admin);
  log('simulator', 'vehicles.discovered', { total, eligible, picked: picked.length });
  if (!picked.length) throw new Error('Không có phương tiện phù hợp (thiết bị GPS ACTIVE đã gắn, xe không bảo trì / ngừng hoạt động)');

  const sims = [];
  for (const { vehicle, device, lastPos } of picked) {
    if (stopping) break;
    try {
      const r = await admin.post(`/api/gps-devices/${device.id}/rotate-key`, {}, { retries: 2 });
      const start = inHcmc(lastPos) ? lastPos : (({ lat, lng }) => ({ lat, lng }))(rng.pick(HCMC_PLACES));
      const sim = new VehicleSim({ cfg, rng, vehicle, device, apiKey: r.data.apiKey, start, admin, ops });
      sims.push(sim);
      log(sim.tag, 'vehicle.ready', {
        code: vehicle.vehicleCode,
        device: device.deviceCode,
        driver: vehicle.currentDriver?.driverCode ?? 'none',
        trips: sim.tripsEnabled,
      });
    } catch (err) {
      stats.errors++;
      log(vehicle.licensePlate, 'vehicle.skipped', { device: device.deviceCode, status: err.status, msg: err.message });
    }
  }
  if (!sims.length) throw new Error('Không cấp được API key cho thiết bị nào');

  const summaryTimer = setInterval(() => logSummary('summary', { vehicles: sims.length }), cfg.summaryEvery * 1000);
  summaryTimer.unref();
  if (cfg.duration > 0) setTimeout(() => shutdown('duration'), cfg.duration * 1000).unref();

  const loops = sims.map((s) => runVehicle(s));
  await Promise.all(loops);

  // ---- graceful shutdown: final batch, then finish the trips we are responsible for
  clearInterval(summaryTimer);
  await Promise.allSettled(sims.map((s) => s.flush()));
  await Promise.allSettled(sims.map((s) => s.finalizeTrip()));
  logSummary('final', { vehicles: sims.length });
}

function shutdown(reason) {
  if (stopping) return;
  stopping = true;
  log('simulator', 'stopping', { reason });
  wake();
}

let signals = 0;
for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    if (++signals > 1) {
      log('simulator', 'force-exit', { signal: sig });
      process.exit(130);
    }
    shutdown(sig);
  });
}

main().then(
  () => process.exit(0),
  (err) => {
    log('simulator', 'fatal.error', { msg: err.message });
    process.exit(1);
  },
);
