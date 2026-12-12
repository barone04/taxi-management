import { ApiRouter, IdParams } from '../../utils/api-router';
import { usersController } from './users.controller';
import { createUserSchema, listUsersQuery, updateUserSchema } from './users.schema';

const ADMIN = ['ADMIN'] as const;

export const usersRoutes = new ApiRouter('/api/users', 'Users')
  .route({ method: 'get', path: '/', summary: 'Danh sách tài khoản', roles: [...ADMIN], query: listUsersQuery }, usersController.list)
  .route({ method: 'get', path: '/roles', summary: 'Danh sách vai trò', roles: [...ADMIN] }, usersController.roles)
  .route({ method: 'get', path: '/:id', summary: 'Chi tiết tài khoản', roles: [...ADMIN], params: IdParams }, usersController.get)
  .route(
    { method: 'post', path: '/', summary: 'Tạo tài khoản', roles: [...ADMIN], body: createUserSchema, successStatus: 201 },
    usersController.create,
  )
  .route(
    { method: 'patch', path: '/:id', summary: 'Cập nhật tài khoản / phân quyền', roles: [...ADMIN], params: IdParams, body: updateUserSchema },
    usersController.update,
  )
  .route(
    { method: 'delete', path: '/:id', summary: 'Khóa tài khoản (soft delete)', roles: [...ADMIN], params: IdParams },
    usersController.remove,
  );
