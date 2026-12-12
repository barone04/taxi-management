import { z } from 'zod';

export const loginSchema = z.object({
  username: z.string().trim().min(1, 'Vui lòng nhập tên đăng nhập').max(255).describe('Tên đăng nhập hoặc email'),
  password: z.string().min(1, 'Vui lòng nhập mật khẩu').max(128),
});

export const refreshSchema = z.object({
  refreshToken: z.string().min(20).max(200).optional().describe('Bỏ trống nếu dùng cookie httpOnly'),
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z
    .string()
    .min(8, 'Mật khẩu tối thiểu 8 ký tự')
    .max(128)
    .regex(/[A-Za-z]/, 'Mật khẩu phải có chữ cái')
    .regex(/[0-9]/, 'Mật khẩu phải có chữ số'),
});

export type LoginInput = z.infer<typeof loginSchema>;
