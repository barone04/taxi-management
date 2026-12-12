import type { z } from 'zod';
import { prisma, type Tx } from '../../database/prisma';
import { audit } from '../../services/audit.service';
import type { AuthUser } from '../../types/auth';
import { generateDeviceApiKey } from '../../utils/crypto';
import { AppError } from '../../utils/errors';
import { pageMeta } from '../../utils/pagination';
import { gpsDevicesRepository } from './gps-devices.repository';
import type { createDeviceSchema, listDevicesQuery, updateDeviceSchema } from './gps-devices.schema';

async function ensureVehicleFree(tx: Tx, vehicleId: string, deviceId?: string) {
  const v = await tx.vehicle.findUnique({ where: { id: vehicleId }, include: { gpsDevice: true } });
  if (!v) throw AppError.notFound('Phương tiện');
  if (v.deactivatedAt) throw AppError.invalidState('Phương tiện đã ngừng sử dụng');
  if (v.gpsDevice && v.gpsDevice.id !== deviceId) {
    throw AppError.conflict(`Phương tiện đã gắn thiết bị ${v.gpsDevice.deviceCode}`);
  }
}

export const gpsDevicesService = {
  async list(q: z.output<typeof listDevicesQuery>) {
    const { items, total } = await gpsDevicesRepository.list(q);
    return { items, meta: pageMeta(q.page, q.pageSize, total) };
  },

  async get(id: string) {
    const d = await gpsDevicesRepository.findById(id);
    if (!d) throw AppError.notFound('Thiết bị GPS');
    return d;
  },

  /** The plain API key is returned only once; only its SHA-256 hash is stored. */
  async create(input: z.output<typeof createDeviceSchema>, actor: AuthUser, ip?: string) {
    const key = generateDeviceApiKey();
    return prisma.$transaction(async (tx) => {
      if (input.vehicleId) await ensureVehicleFree(tx, input.vehicleId);
      const d = await tx.gpsDevice.create({
        data: { ...input, apiKeyHash: key.hash, apiKeyPrefix: key.prefix },
      });
      const out = await gpsDevicesRepository.findById(d.id, tx);
      await audit({ userId: actor.id, action: 'CREATE', entityType: 'gps_device', entityId: d.id, newValue: out, ip }, tx);
      return { ...out, apiKey: key.key };
    });
  },

  async update(id: string, input: z.output<typeof updateDeviceSchema>, actor: AuthUser, ip?: string) {
    return prisma.$transaction(async (tx) => {
      const before = await gpsDevicesRepository.findById(id, tx);
      if (!before) throw AppError.notFound('Thiết bị GPS');
      if (input.vehicleId) await ensureVehicleFree(tx, input.vehicleId, id);
      await tx.gpsDevice.update({ where: { id }, data: input });
      const after = await gpsDevicesRepository.findById(id, tx);
      await audit({ userId: actor.id, action: 'UPDATE', entityType: 'gps_device', entityId: id, oldValue: before, newValue: after, ip }, tx);
      return after;
    });
  },

  async rotateKey(id: string, actor: AuthUser, ip?: string) {
    const key = generateDeviceApiKey();
    return prisma.$transaction(async (tx) => {
      const before = await gpsDevicesRepository.findById(id, tx);
      if (!before) throw AppError.notFound('Thiết bị GPS');
      await tx.gpsDevice.update({ where: { id }, data: { apiKeyHash: key.hash, apiKeyPrefix: key.prefix } });
      await audit({ userId: actor.id, action: 'ROTATE_API_KEY', entityType: 'gps_device', entityId: id, ip }, tx);
      return { ...(await gpsDevicesRepository.findById(id, tx)), apiKey: key.key };
    });
  },

  /** Revoke: device becomes INACTIVE, its key is invalidated; GPS history is kept. */
  async deactivate(id: string, actor: AuthUser, ip?: string) {
    return prisma.$transaction(async (tx) => {
      const before = await gpsDevicesRepository.findById(id, tx);
      if (!before) throw AppError.notFound('Thiết bị GPS');
      await tx.gpsDevice.update({ where: { id }, data: { status: 'INACTIVE', apiKeyHash: null, apiKeyPrefix: null } });
      await audit({ userId: actor.id, action: 'DEACTIVATE', entityType: 'gps_device', entityId: id, oldValue: before, ip }, tx);
      return gpsDevicesRepository.findById(id, tx);
    });
  },
};
