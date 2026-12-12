import { z } from 'zod';
import { ROLES } from '../../types/auth';
import { paginationQuery } from '../../utils/pagination';

const password = z
  .string()
  .min(8, 'Mật khẩu tối thiểu 8 ký tự')
  .max(128)
  .regex(/[A-Za-z]/, 'Mật khẩu phải có chữ cái')
  .regex(/[0-9]/, 'Mật khẩu phải có chữ số');

export const listUsersQuery = z.object({
  ...paginationQuery,
  sortBy: z.enum(['createdAt', 'username', 'fullName', 'lastLoginAt']).default('createdAt'),
  role: z.enum(ROLES).optional(),
  isActive: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => (v === undefined ? undefined : v === 'true')),
});

export const createUserSchema = z.object({
  username: z.string().trim().regex(/^[a-zA-Z0-9_.-]{3,50}$/, 'Tên đăng nhập 3-50 ký tự: chữ, số, _ . -'),
  email: z.email('Email không hợp lệ').max(255),
  fullName: z.string().trim().min(2).max(120),
  password,
  role: z.enum(ROLES),
  isActive: z.boolean().default(true),
  driverId: z.uuid().optional().describe('Liên kết tài khoản với hồ sơ tài xế (role DRIVER)'),
});

export const updateUserSchema = z
  .object({
    email: z.email().max(255),
    fullName: z.string().trim().min(2).max(120),
    password,
    role: z.enum(ROLES),
    isActive: z.boolean(),
    driverId: z.uuid().nullable(),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Không có dữ liệu cập nhật');

export type CreateUserInput = z.output<typeof createUserSchema>;
export type UpdateUserInput = z.output<typeof updateUserSchema>;
export type ListUsersQuery = z.output<typeof listUsersQuery>;
