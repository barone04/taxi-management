import { z } from 'zod';
import { paginationQuery } from '../../utils/pagination';

export const VEHICLE_STATUSES = ['AVAILABLE', 'ON_TRIP', 'MAINTENANCE', 'OFFLINE'] as const;
const currentYear = new Date().getFullYear();

export const listVehiclesQuery = z.object({
  ...paginationQuery,
  sortBy: z.enum(['vehicleCode', 'licensePlate', 'brand', 'manufactureYear', 'status', 'createdAt']).default('vehicleCode'),
  sortOrder: z.enum(['asc', 'desc']).default('asc'),
  status: z.enum(VEHICLE_STATUSES).optional(),
  brand: z.string().trim().max(50).optional(),
  includeDeactivated: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
});

const plate = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[0-9]{2}[A-Z]{1,2}[0-9]?-?[0-9]{3}\.?[0-9]{2}$/, 'Biển số không hợp lệ (VD: 51A-123.45)');

export const createVehicleSchema = z.object({
  vehicleCode: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{3,20}$/, 'Mã phương tiện 3-20 ký tự (A-Z, 0-9, -)'),
  licensePlate: plate,
  brand: z.string().trim().min(1).max(50),
  model: z.string().trim().min(1).max(50),
  seatCapacity: z.coerce.number().int().min(2).max(50),
  manufactureYear: z.coerce.number().int().min(1990).max(currentYear + 1),
  color: z.string().trim().max(30).optional(),
  status: z.enum(['AVAILABLE', 'MAINTENANCE', 'OFFLINE']).default('AVAILABLE'),
  gpsDeviceId: z.uuid().optional().describe('Gắn thiết bị GPS (chưa gắn xe khác)'),
  driverId: z.uuid().optional().describe('Phân công tài xế hiện tại'),
});

export const updateVehicleSchema = z
  .object({
    licensePlate: plate,
    brand: z.string().trim().min(1).max(50),
    model: z.string().trim().min(1).max(50),
    seatCapacity: z.coerce.number().int().min(2).max(50),
    manufactureYear: z.coerce.number().int().min(1990).max(currentYear + 1),
    color: z.string().trim().max(30).nullable(),
    status: z.enum(['AVAILABLE', 'MAINTENANCE', 'OFFLINE']),
    gpsDeviceId: z.uuid().nullable(),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Không có dữ liệu cập nhật');

export const assignDriverSchema = z.object({
  driverId: z.uuid().nullable().describe('null để gỡ tài xế hiện tại'),
  note: z.string().trim().max(255).optional(),
});

export const journeysQuery = z.object({
  from: z.coerce.date(),
  to: z.coerce.date(),
  status: z.enum(['PENDING', 'ASSIGNED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED']).optional(),
});

export type ListVehiclesQuery = z.output<typeof listVehiclesQuery>;
export type CreateVehicleInput = z.output<typeof createVehicleSchema>;
export type UpdateVehicleInput = z.output<typeof updateVehicleSchema>;
