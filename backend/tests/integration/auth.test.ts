import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { api, bearer, login } from '../helpers/api';
import { createFleetUnit, createUser, prisma, resetDatabase, TEST_PASSWORD } from '../helpers/db';

let dispatcherName: string;
let driverName: string;

beforeAll(async () => {
  await resetDatabase();
  dispatcherName = (await createUser({ role: 'DISPATCHER', username: 'disp_auth' })).username;
  await createUser({ role: 'DISPATCHER', username: 'disp_locked', isActive: false });
  driverName = (await createFleetUnit()).driverUser.username;
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('POST /api/auth/login', () => {
  it('returns tokens, the user and a httpOnly refresh cookie', async () => {
    const res = await api().post('/api/auth/login').send({ username: dispatcherName, password: TEST_PASSWORD });
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data).toMatchObject({
      accessToken: expect.any(String),
      refreshToken: expect.any(String),
      expiresIn: 900,
      user: { username: dispatcherName, role: 'DISPATCHER', driverId: null },
    });
    const cookies = ([] as string[]).concat(res.headers['set-cookie'] ?? []);
    expect(cookies.some((c) => c.startsWith('tms_rt=') && /HttpOnly/i.test(c))).toBe(true);
    const user = await prisma.user.findUniqueOrThrow({ where: { username: dispatcherName } });
    expect(user.lastLoginAt).not.toBeNull();
  });

  it('accepts the email as login name', async () => {
    const res = await api().post('/api/auth/login').send({ username: `${dispatcherName}@test.local`, password: TEST_PASSWORD });
    expect(res.status).toBe(200);
  });

  it('rejects a wrong password with 401 INVALID_CREDENTIALS', async () => {
    const res = await api().post('/api/auth/login').send({ username: dispatcherName, password: 'wrong-password-1' });
    expect(res.status).toBe(401);
    expect(res.body).toMatchObject({ success: false, error: { code: 'INVALID_CREDENTIALS' } });
    expect(res.body.data).toBeUndefined();
  });

  it('rejects an unknown user with the same 401', async () => {
    const res = await api().post('/api/auth/login').send({ username: 'nobody_here', password: TEST_PASSWORD });
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('INVALID_CREDENTIALS');
  });

  it('refuses an inactive (locked) user even with the right password', async () => {
    const res = await api().post('/api/auth/login').send({ username: 'disp_locked', password: TEST_PASSWORD });
    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({ success: false, error: { code: 'FORBIDDEN' } });
    expect(res.body.data).toBeUndefined();
  });

  it('validates the body (400)', async () => {
    const res = await api().post('/api/auth/login').send({ username: '' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });
});

describe('POST /api/auth/refresh (rotation)', () => {
  it('rotates the refresh token; reusing the old one returns 401 and revokes the whole family', async () => {
    const first = await login(dispatcherName);

    const r1 = await api().post('/api/auth/refresh').send({ refreshToken: first.refreshToken });
    expect(r1.status).toBe(200);
    const second = r1.body.data;
    expect(second.refreshToken).not.toBe(first.refreshToken);
    expect(second.accessToken).toEqual(expect.any(String));

    // the new access token works
    const me = await api().get('/api/auth/me').set(bearer(second.accessToken));
    expect(me.status).toBe(200);

    // reuse of the rotated (old) token => theft suspected
    const reuse = await api().post('/api/auth/refresh').send({ refreshToken: first.refreshToken });
    expect(reuse.status).toBe(401);
    expect(reuse.body.success).toBe(false);

    // ...and the legitimately rotated token is now revoked as well
    const afterReuse = await api().post('/api/auth/refresh').send({ refreshToken: second.refreshToken });
    expect(afterReuse.status).toBe(401);

    const userId = first.user.id;
    const active = await prisma.refreshToken.count({ where: { userId, revokedAt: null } });
    expect(active).toBe(0);
    const reuseAudit = await prisma.auditLog.count({ where: { userId, action: 'REFRESH_TOKEN_REUSE' } });
    expect(reuseAudit).toBeGreaterThan(0);
  });

  it('accepts the refresh token from the cookie', async () => {
    const agent = (await import('supertest')).default.agent((await import('../helpers/api')).getApp());
    const l = await agent.post('/api/auth/login').send({ username: driverName, password: TEST_PASSWORD });
    expect(l.status).toBe(200);
    const r = await agent.post('/api/auth/refresh').send({});
    expect(r.status).toBe(200);
    expect(r.body.data.refreshToken).not.toBe(l.body.data.refreshToken);
  });

  it('rejects an unknown token and a missing token with 401', async () => {
    expect((await api().post('/api/auth/refresh').send({ refreshToken: 'x'.repeat(40) })).status).toBe(401);
    expect((await api().post('/api/auth/refresh').send({})).status).toBe(401);
  });
});

describe('POST /api/auth/logout', () => {
  it('revokes the refresh token', async () => {
    const s = await login(dispatcherName);
    const res = await api().post('/api/auth/logout').set(bearer(s.accessToken)).send({ refreshToken: s.refreshToken });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, data: { loggedOut: true } });

    const stored = await prisma.refreshToken.findMany({ where: { userId: s.user.id } });
    const revokedCount = stored.filter((t) => t.revokedAt !== null).length;
    expect(revokedCount).toBeGreaterThan(0);

    const refresh = await api().post('/api/auth/refresh').send({ refreshToken: s.refreshToken });
    expect(refresh.status).toBe(401);
    expect(await prisma.auditLog.count({ where: { userId: s.user.id, action: 'LOGOUT' } })).toBe(1);
  });
});

describe('GET /api/auth/me', () => {
  it('returns the current dispatcher', async () => {
    const s = await login(dispatcherName);
    const res = await api().get('/api/auth/me').set(bearer(s.accessToken));
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ username: dispatcherName, role: 'DISPATCHER', isActive: true, driver: null });
    expect(res.body.data.passwordHash).toBeUndefined();
  });

  it('returns the driver profile with the current vehicle', async () => {
    const s = await login(driverName);
    const res = await api().get('/api/auth/me').set(bearer(s.accessToken));
    expect(res.status).toBe(200);
    expect(res.body.data.role).toBe('DRIVER');
    expect(res.body.data.driver).toMatchObject({ id: s.user.driverId, status: 'ACTIVE' });
    expect(res.body.data.driver.currentVehicle).toEqual(expect.objectContaining({ id: expect.any(String) }));
  });

  it('requires a valid token', async () => {
    expect((await api().get('/api/auth/me')).status).toBe(401);
    const bad = await api().get('/api/auth/me').set(bearer('not-a-jwt'));
    expect(bad.status).toBe(401);
    expect(bad.body).toMatchObject({ success: false, error: { code: 'UNAUTHORIZED' } });
  });

  it('rejects the access token of a user deactivated after login', async () => {
    const u = await createUser({ role: 'DISPATCHER' });
    const s = await login(u.username);
    await prisma.user.update({ where: { id: u.id }, data: { isActive: false } });
    expect((await api().get('/api/auth/me').set(bearer(s.accessToken))).status).toBe(401);
  });
});
