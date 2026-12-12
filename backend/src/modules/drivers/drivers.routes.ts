import { ApiRouter, IdParams } from '../../utils/api-router';
import { driversController } from './drivers.controller';
import { assignVehicleSchema, createDriverSchema, listDriversQuery, updateDriverSchema } from './drivers.schema';

const ADMIN = ['ADMIN'] as const;
const OPS = ['ADMIN', 'DISPATCHER'] as const;
const ALL = ['ADMIN', 'DISPATCHER', 'DRIVER'] as const;

export const driversRoutes = new ApiRouter('/api/drivers', 'Drivers')
  .route(
    { method: 'get', path: '/', summary: 'Danh sách tài xế (tìm kiếm, lọc, phân trang)', roles: [...OPS], query: listDriversQuery },
    driversController.list,
  )
  .route(
    { method: 'post', path: '/', summary: 'Thêm tài xế (tùy chọn tạo tài khoản)', roles: [...ADMIN], body: createDriverSchema, successStatus: 201 },
    driversController.create,
  )
  .route({ method: 'get', path: '/:id', summary: 'Chi tiết tài xế + thống kê', roles: [...ALL], params: IdParams }, driversController.get)
  .route(
    { method: 'patch', path: '/:id', summary: 'Cập nhật tài xế', roles: [...ADMIN], params: IdParams, body: updateDriverSchema },
    driversController.update,
  )
  .route(
    { method: 'delete', path: '/:id', summary: 'Ngừng hoạt động tài xế (soft delete)', roles: [...ADMIN], params: IdParams },
    driversController.remove,
  )
  .route(
    {
      method: 'post',
      path: '/:id/assign-vehicle',
      summary: 'Phân công / gỡ phương tiện cho tài xế',
      roles: [...OPS],
      params: IdParams,
      body: assignVehicleSchema,
    },
    driversController.assignVehicle,
  )
  .route(
    { method: 'get', path: '/:id/assignments', summary: 'Lịch sử phân công phương tiện', roles: [...ALL], params: IdParams },
    driversController.assignments,
  );
