import type { Server } from 'socket.io';

/**
 * Thin indirection over Socket.IO so business services can publish events
 * without depending on the HTTP server (and so tests can observe events).
 *
 * Rooms:
 *  - `ops`            admins & dispatchers (all vehicles / trips)
 *  - `vehicle:<id>`   anyone following one vehicle (drivers join their own)
 *  - `user:<id>`      per-user notifications (e.g. trip assigned to a driver)
 */
let io: Server | null = null;

export const SocketEvents = {
  VEHICLE_POSITION: 'vehicle:position',
  VEHICLE_STATUS: 'vehicle:status',
  TRIP_UPDATED: 'trip:updated',
} as const;

export function attachIo(server: Server | null) {
  io = server;
}

export function emitToOps(event: string, payload: unknown) {
  io?.to('ops').emit(event, payload);
}

export function emitVehicle(vehicleId: string, event: string, payload: unknown) {
  // `ops` and `vehicle:<id>` may overlap; Socket.IO de-duplicates sockets across rooms in one emit.
  io?.to(['ops', `vehicle:${vehicleId}`]).emit(event, payload);
}

export function emitToUser(userId: string, event: string, payload: unknown) {
  io?.to(`user:${userId}`).emit(event, payload);
}
