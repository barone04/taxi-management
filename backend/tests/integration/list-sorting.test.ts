import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { api, bearer, tokenFor } from '../helpers/api';
import { createFleetUnit, createUser, prisma, resetDatabase } from '../helpers/db';

// Regression: orderBy with `nulls` on a non-nullable column made Prisma throw (HTTP 500).
const SORTS: Record<string, string[]> = {
  '/api/users': ['createdAt', 'username', 'fullName', 'lastLoginAt'],
  '/api/vehicles': ['vehicleCode', 'licensePlate', 'brand', 'manufactureYear', 'status', 'createdAt'],
  '/api/drivers': ['driverCode', 'fullName', 'licenseExpiryDate', 'status', 'createdAt'],
  '/api/gps-devices': ['deviceCode', 'imei', 'lastSeenAt', 'createdAt', 'status'],
};

let admin: string;

beforeAll(async () => {
  await resetDatabase();
  admin = await tokenFor((await createUser({ role: 'ADMIN' })).username);
  await createFleetUnit();
  await createFleetUnit();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('list endpoints accept every declared sortBy', () => {
  const cases = Object.entries(SORTS).flatMap(([path, fields]) =>
    fields.flatMap((f) => (['asc', 'desc'] as const).map((o) => [path, f, o] as const)),
  );
  it.each(cases)('%s sortBy=%s %s', async (path, sortBy, sortOrder) => {
    const res = await api().get(path).query({ sortBy, sortOrder }).set(bearer(admin));
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(Array.isArray(res.body.data)).toBe(true);
  });

  it('default sort works on every list', async () => {
    for (const path of Object.keys(SORTS)) {
      const res = await api().get(path).set(bearer(admin));
      expect(res.status, path).toBe(200);
    }
  });
});
