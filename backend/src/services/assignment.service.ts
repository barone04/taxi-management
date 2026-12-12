import type { Tx } from '../database/prisma';
import { AppError } from '../utils/errors';

/**
 * Change the current driver of a vehicle (vehicle_assignments keeps history).
 * Must run inside a transaction. Partial unique indexes guarantee one open
 * assignment per vehicle and per driver.
 */
export async function assignDriverToVehicle(
  tx: Tx,
  args: { vehicleId: string; driverId: string | null; actorId: string | null; note?: string },
) {
  const vehicle = await tx.vehicle.findUnique({ where: { id: args.vehicleId } });
  if (!vehicle) throw AppError.notFound('Phương tiện');
  if (vehicle.deactivatedAt) throw AppError.invalidState('Phương tiện đã ngừng sử dụng');

  const runningTrip = await tx.trip.findFirst({
    where: {
      status: 'IN_PROGRESS',
      OR: [{ vehicleId: args.vehicleId }, ...(args.driverId ? [{ driverId: args.driverId }] : [])],
    },
    select: { tripCode: true },
  });
  if (runningTrip) {
    throw AppError.invalidState(`Không thể đổi phân công khi chuyến ${runningTrip.tripCode} đang thực hiện`);
  }

  if (args.driverId) {
    const driver = await tx.driver.findUnique({ where: { id: args.driverId } });
    if (!driver) throw AppError.notFound('Tài xế');
    if (driver.status !== 'ACTIVE') throw AppError.invalidState('Tài xế không ở trạng thái hoạt động');
  }

  const now = new Date();
  const current = await tx.vehicleAssignment.findFirst({ where: { vehicleId: args.vehicleId, unassignedAt: null } });
  if (current && current.driverId === args.driverId) return current; // no-op

  await tx.vehicleAssignment.updateMany({
    where: {
      unassignedAt: null,
      OR: [{ vehicleId: args.vehicleId }, ...(args.driverId ? [{ driverId: args.driverId }] : [])],
    },
    data: { unassignedAt: now },
  });
  if (!args.driverId) return null;
  return tx.vehicleAssignment.create({
    data: {
      vehicleId: args.vehicleId,
      driverId: args.driverId,
      assignedAt: now,
      assignedBy: args.actorId,
      note: args.note,
    },
  });
}
