import { authLimiter } from '../../middlewares/rate-limit.middleware';
import { ApiRouter } from '../../utils/api-router';
import { authController } from './auth.controller';
import { changePasswordSchema, loginSchema, refreshSchema } from './auth.schema';

export const authRoutes = new ApiRouter('/api/auth', 'Authentication')
  .route(
    {
      method: 'post',
      path: '/login',
      summary: 'Đăng nhập',
      description: 'Trả về access token (JWT) và refresh token (đồng thời đặt cookie httpOnly).',
      auth: 'none',
      body: loginSchema,
      middlewares: [authLimiter],
    },
    authController.login,
  )
  .route(
    {
      method: 'post',
      path: '/refresh',
      summary: 'Làm mới access token (xoay vòng refresh token)',
      auth: 'none',
      body: refreshSchema,
      middlewares: [authLimiter],
    },
    authController.refresh,
  )
  .route(
    { method: 'post', path: '/logout', summary: 'Đăng xuất, thu hồi refresh token', auth: 'none', body: refreshSchema },
    authController.logout,
  )
  .route({ method: 'get', path: '/me', summary: 'Thông tin người dùng hiện tại' }, authController.me)
  .route(
    { method: 'post', path: '/change-password', summary: 'Đổi mật khẩu', body: changePasswordSchema },
    authController.changePassword,
  );
