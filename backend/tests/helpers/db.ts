import bcrypt from 'bcryptjs';
import { prisma } from '../../src/database/prisma';
import { invalidateSettingsCache } from '../../src/services/settings.service';
import type { RoleName } from '../../src/types/auth';
import { generateDeviceApiKey } from '../../src/utils/crypto';
import { assertTestDatabase } from './test-env';

export { prisma };

export const TEST_PASSWORD = 'Test-password-123';
// Low cost factor keeps the suite fast; bcrypt.compare works with any cost.
const PASSWORD_HASH = bcrypt.hashSync(TEST_PASSWORD, 4);

/** Business tables only: `roles` and `system_settings` (reference data from the migration) are kept. */
const BUSINESS_TABLES = [
  'gps_positions',
  'vehicle_last_positions',
  'trip_status_histories',
  'trips',
  'vehicle_assignments',
  'gps_devices',
  'drivers',
  'refresh_tokens',
  'audit_logs',
  'users',
  'vehicles',
];

export async function resetDatabase() {
  assertTestDatabase(process.env.DATABASE_URL);
  await prisma.$executeRawUnsafe(`TRUNCATE ${BUSINESS_TABLES.join(', ')} RESTART IDENTITY CASCADE`);
  invalidateSettingsCache();
}

let seq = 0;
const next = () => ++seq;
const pad = (n: number, len: number) => String(n).padStart(len, '0');

async function roleId(name: RoleName) {
  const role = await prisma.role.findUniqueOrThrow({ where: { name } });
  return role.id;
}

export async function createUser(opts: { role: RoleName; username?: string; isActive?: boolean; password?: string }) {
  const n = next();
  const username = opts.username ?? `${opts.role.toLowerCase()}_${n}`;
  return prisma.user.create({
    data: {
      username,
      email: `${username}@test.local`,
      fullName: `Test ${opts.role} ${n}`,
      passwordHash: opts.password ? bcrypt.hashSync(opts.password, 4) : PASSWORD_HASH,
      roleId: await roleId(opts.role),
      isActive: opts.isActive ?? true,
    },
  });
}

/** Driver profile, optionally with a DRIVER login account. */
export async function createDriver(opts: { withUser?: boolean; status?: 'ACTIVE' | 'ON_LEAVE' | 'INACTIVE' } = {}) {
  const n = next();
  const user = opts.withUser === false ? null : await createUser({ role: 'DRIVER', username: `driver_${n}` });
  const driver = await prisma.driver.create({
    data: {
      userId: user?.id ?? null,
      driverCode: `TD${pad(n, 5)}`,
      fullName: `Tai Xe ${n}`,
      phone: `09${pad(n, 8)}`,
      licenseNumber: `LIC${pad(n, 9)}`,
      licenseExpiryDate: new Date(Date.now() + 365 * 86_400_000),
      status: opts.status ?? 'ACTIVE',
    },
  });
  return { driver, user };
}

export async function createVehicle(opts: { status?: 'AVAILABLE' | 'ON_TRIP' | 'MAINTENANCE' | 'OFFLINE'; licensePlate?: string } = {}) {
  const n = next();
  return prisma.vehicle.create({
    data: {
      vehicleCode: `TV${pad(n, 5)}`,
      licensePlate: opts.licensePlate ?? `51A-${pad(100 + (n % 900), 3)}.${pad(n % 100, 2)}`,
      brand: 'Toyota',
      model: 'Vios',
      seatCapacity: 4,
      manufactureYear: 2022,
      status: opts.status ?? 'AVAILABLE',
    },
  });
}

/** GPS device attached to a vehicle; returns the plain API key (only the hash is stored). */
export async function createDevice(vehicleId: string | null, status: 'ACTIVE' | 'INACTIVE' = 'ACTIVE') {
  const n = next();
  const key = generateDeviceApiKey();
  const device = await prisma.gpsDevice.create({
    data: {
      vehicleId,
      deviceCode: `TGPS-${pad(n, 5)}`,
      imei: `86${pad(n, 13)}`,
      apiKeyHash: key.hash,
      apiKeyPrefix: key.prefix,
      status,
    },
  });
  return { device, apiKey: key.key };
}

export function assignDriver(vehicleId: string, driverId: string) {
  return prisma.vehicleAssignment.create({ data: { vehicleId, driverId } });
}

/** A ready-to-drive unit: vehicle + GPS device + driver (with account) currently assigned to it. */
export async function createFleetUnit(opts: { vehicleStatus?: 'AVAILABLE' | 'MAINTENANCE' | 'OFFLINE'; licensePlate?: string } = {}) {
  const vehicle = await createVehicle({ status: opts.vehicleStatus, licensePlate: opts.licensePlate });
  const { driver, user } = await createDriver();
  await assignDriver(vehicle.id, driver.id);
  const { device, apiKey } = await createDevice(vehicle.id);
  return { vehicle, driver, driverUser: user!, device, apiKey };
}
