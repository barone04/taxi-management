import { z } from 'zod';
import { paginationQuery } from '../../utils/pagination';

export const DRIVER_STATUSES = ['ACTIVE', 'ON_LEAVE', 'INACTIVE'] as const;

const phone = z.string().trim().regex(/^\+?[0-9]{9,15}$/, 'Số điện thoại không hợp lệ');

export const listDriversQuery = z.object({
  ...paginationQuery,
  sortBy: z.enum(['driverCode', 'fullName', 'licenseExpiryDate', 'status', 'createdAt']).default('driverCode'),
  sortOrder: z.enum(['asc', 'desc']).default('asc'),
  status: z.enum(DRIVER_STATUSES).optional(),
  licenseExpiringWithinDays: z.coerce.number().int().min(0).max(3650).optional(),
  hasVehicle: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => (v === undefined ? undefined : v === 'true')),
});

export const createDriverSchema = z.object({
  driverCode: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{3,20}$/, 'Mã tài xế 3-20 ký tự (A-Z, 0-9, -)'),
  fullName: z.string().trim().min(2).max(120),
  phone,
  email: z.email('Email không hợp lệ').max(255).optional(),
  licenseNumber: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{6,30}$/, 'Số GPLX không hợp lệ'),
  licenseExpiryDate: z.iso.date('Ngày hết hạn GPLX không hợp lệ (YYYY-MM-DD)'),
  status: z.enum(DRIVER_STATUSES).default('ACTIVE'),
  vehicleId: z.uuid().optional().describe('Phân công phương tiện ngay khi tạo'),
  account: z
    .object({
      username: z.string().trim().regex(/^[a-zA-Z0-9_.-]{3,50}$/),
      password: z.string().min(8).max(128).regex(/[A-Za-z]/).regex(/[0-9]/),
    })
    .optional()
    .describe('Tạo tài khoản đăng nhập (vai trò DRIVER) cho tài xế'),
});

export const updateDriverSchema = z
  .object({
    fullName: z.string().trim().min(2).max(120),
    phone,
    email: z.email().max(255).nullable(),
    licenseNumber: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{6,30}$/),
    licenseExpiryDate: z.iso.date(),
    status: z.enum(DRIVER_STATUSES),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Không có dữ liệu cập nhật');

export const assignVehicleSchema = z.object({
  vehicleId: z.uuid().nullable().describe('null để gỡ phương tiện'),
  note: z.string().trim().max(255).optional(),
});

export type ListDriversQuery = z.output<typeof listDriversQuery>;
export type CreateDriverInput = z.output<typeof createDriverSchema>;
export type UpdateDriverInput = z.output<typeof updateDriverSchema>;
