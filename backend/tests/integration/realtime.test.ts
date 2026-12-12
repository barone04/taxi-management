import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { io as ioClient, type Socket } from 'socket.io-client';
import type { Server } from 'socket.io';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app';
import { createSocketServer } from '../../src/sockets';
import { attachIo } from '../../src/services/realtime.service';
import { createFleetUnit, createUser, prisma, resetDatabase } from '../helpers/db';
import { straightTrack } from '../helpers/gps';
import { tokenFor } from '../helpers/api';
import request from 'supertest';

let server: http.Server;
let io: Server;
let url: string;
let dispatcher: string;
const clients: Socket[] = [];

beforeAll(async () => {
  await resetDatabase();
  dispatcher = await tokenFor((await createUser({ role: 'DISPATCHER' })).username);
  server = http.createServer(createApp());
  io = createSocketServer(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(() => {
  while (clients.length) clients.pop()!.disconnect();
});

afterAll(async () => {
  attachIo(null);
  await new Promise<void>((resolve) => io.close(() => resolve()));
  await prisma.$disconnect();
});

function connect(auth: Record<string, unknown>) {
  const socket = ioClient(url, { auth, transports: ['websocket'], reconnection: false, forceNew: true });
  clients.push(socket);
  return socket;
}

function once<T>(socket: Socket, event: string, timeoutMs = 5000): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`timeout waiting for "${event}"`)), timeoutMs);
    socket.once(event, (payload: T) => {
      clearTimeout(timer);
      resolve(payload);
    });
  });
}

describe('Socket.IO realtime', () => {
  it('pushes vehicle:position to a dispatcher when a device posts a GPS point', async () => {
    const unit = await createFleetUnit();
    const socket = connect({ token: dispatcher });
    const ready = await once<{ role: string; rooms: string[] }>(socket, 'ready');
    expect(ready.role).toBe('DISPATCHER');
    expect(ready.rooms).toContain('ops');

    const point = straightTrack(Date.now() - 30_000, 1)[0];
    const received = once<{ vehicleId: string; position: { lat: number; lng: number; recordedAt: string } }>(socket, 'vehicle:position');
    const res = await request(url).post('/api/gps/positions').set('X-API-Key', unit.apiKey).send(point);
    expect(res.status).toBe(201);

    const evt = await received;
    expect(evt.vehicleId).toBe(unit.vehicle.id);
    expect(evt.position.lat).toBeCloseTo(point.latitude, 6);
    expect(evt.position.lng).toBeCloseTo(point.longitude, 6);
    expect(evt.position.recordedAt).toBe(point.recordedAt);
  });

  it('a driver only joins the room of the assigned vehicle', async () => {
    const mine = await createFleetUnit();
    const other = await createFleetUnit();
    const socket = connect({ token: await tokenFor(mine.driverUser.username) });
    const ready = await once<{ rooms: string[] }>(socket, 'ready');
    expect(ready.rooms).toContain(`vehicle:${mine.vehicle.id}`);
    expect(ready.rooms).not.toContain('ops');

    const seen: string[] = [];
    socket.on('vehicle:position', (e: { vehicleId: string }) => seen.push(e.vehicleId));
    const minePosition = once(socket, 'vehicle:position');
    await request(url).post('/api/gps/positions').set('X-API-Key', other.apiKey).send(straightTrack(Date.now() - 20_000, 1)[0]);
    await request(url).post('/api/gps/positions').set('X-API-Key', mine.apiKey).send(straightTrack(Date.now() - 10_000, 1)[0]);
    await minePosition;
    // give a stray event for the other vehicle a moment to arrive (it must not)
    await new Promise((r) => setTimeout(r, 200));
    expect(seen).toEqual([mine.vehicle.id]);
  });

  it('rejects a connection without a token or with an invalid token', async () => {
    const noToken = connect({});
    const err = await once<Error>(noToken, 'connect_error');
    expect(err.message).toBe('UNAUTHORIZED');
    expect(noToken.connected).toBe(false);

    const badToken = connect({ token: 'garbage.token.value' });
    const err2 = await once<Error>(badToken, 'connect_error');
    expect(err2.message).toBe('UNAUTHORIZED');
  });
});
