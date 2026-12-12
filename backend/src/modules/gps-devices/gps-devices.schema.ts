import { z } from 'zod';
import { paginationQuery } from '../../utils/pagination';

export const listDevicesQuery = z.object({
  ...paginationQuery,
  sortBy: z.enum(['deviceCode', 'imei', 'lastSeenAt', 'createdAt', 'status']).default('deviceCode'),
  sortOrder: z.enum(['asc', 'desc']).default('asc'),
  status: z.enum(['ACTIVE', 'INACTIVE']).optional(),
  attached: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => (v === undefined ? undefined : v === 'true')),
});

export const createDeviceSchema = z.object({
  deviceCode: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{3,30}$/, 'Mã thiết bị 3-30 ký tự (A-Z, 0-9, -)'),
  imei: z.string().trim().regex(/^[0-9]{14,17}$/, 'IMEI gồm 14-17 chữ số'),
  vehicleId: z.uuid().optional(),
  status: z.enum(['ACTIVE', 'INACTIVE']).default('ACTIVE'),
});

export const updateDeviceSchema = z
  .object({
    imei: z.string().trim().regex(/^[0-9]{14,17}$/),
    vehicleId: z.uuid().nullable(),
    status: z.enum(['ACTIVE', 'INACTIVE']),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Không có dữ liệu cập nhật');
