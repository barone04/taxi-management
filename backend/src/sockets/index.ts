import type { Server as HttpServer } from 'node:http';
import { Server } from 'socket.io';
import { env } from '../config/env';
import { logger } from '../config/logger';
import { prisma } from '../database/prisma';
import { resolveUserFromToken } from '../middlewares/auth.middleware';
import { attachIo } from '../services/realtime.service';
import type { AuthUser } from '../types/auth';

/**
 * Socket.IO server. Every connection must present a valid access token
 * (`auth: { token }` in the handshake). Sockets are placed in rooms by role:
 *   ADMIN / DISPATCHER -> `ops` (all vehicles)
 *   DRIVER             -> `vehicle:<assigned vehicle id>` only
 */
export function createSocketServer(httpServer: HttpServer) {
  const io = new Server(httpServer, {
    path: '/socket.io',
    cors: { origin: env.corsOrigins, credentials: true },
    pingInterval: 20_000,
    pingTimeout: 20_000,
  });

  io.use(async (socket, next) => {
    try {
      const raw = (socket.handshake.auth?.token as string | undefined) ?? socket.handshake.headers.authorization;
      const token = raw?.startsWith('Bearer ') ? raw.slice(7) : raw;
      if (!token) return next(new Error('UNAUTHORIZED'));
      socket.data.user = await resolveUserFromToken(token);
      next();
    } catch {
      next(new Error('UNAUTHORIZED'));
    }
  });

  io.on('connection', async (socket) => {
    const user = socket.data.user as AuthUser;
    await socket.join(`user:${user.id}`);
    if (user.role === 'ADMIN' || user.role === 'DISPATCHER') {
      await socket.join('ops');
    } else if (user.driverId) {
      const a = await prisma.vehicleAssignment.findFirst({ where: { driverId: user.driverId, unassignedAt: null } });
      if (a) await socket.join(`vehicle:${a.vehicleId}`);
    }
    socket.emit('ready', { userId: user.id, role: user.role, rooms: [...socket.rooms].filter((r) => r !== socket.id) });
    logger.debug({ userId: user.id, role: user.role }, 'socket connected');
  });

  attachIo(io);
  return io;
}
