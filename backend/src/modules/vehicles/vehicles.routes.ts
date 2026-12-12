import { ApiRouter, IdParams } from '../../utils/api-router';
import { vehiclesController } from './vehicles.controller';
import {
  assignDriverSchema,
  createVehicleSchema,
  journeysQuery,
  listVehiclesQuery,
  updateVehicleSchema,
} from './vehicles.schema';

const ADMIN = ['ADMIN'] as const;
const OPS = ['ADMIN', 'DISPATCHER'] as const;
const ALL = ['ADMIN', 'DISPATCHER', 'DRIVER'] as const;

export const vehiclesRoutes = new ApiRouter('/api/vehicles', 'Vehicles')
  .route(
    { method: 'get', path: '/', summary: 'Danh sách phương tiện (tìm kiếm, lọc, phân trang)', roles: [...OPS], query: listVehiclesQuery },
    vehiclesController.list,
  )
  .route(
    { method: 'post', path: '/', summary: 'Thêm phương tiện', roles: [...ADMIN], body: createVehicleSchema, successStatus: 201 },
    vehiclesController.create,
  )
  .route({ method: 'get', path: '/:id', summary: 'Chi tiết phương tiện', roles: [...OPS], params: IdParams }, vehiclesController.get)
  .route(
    { method: 'patch', path: '/:id', summary: 'Cập nhật phương tiện', roles: [...ADMIN], params: IdParams, body: updateVehicleSchema },
    vehiclesController.update,
  )
  .route(
    { method: 'delete', path: '/:id', summary: 'Ngừng sử dụng phương tiện (soft delete)', roles: [...ADMIN], params: IdParams },
    vehiclesController.remove,
  )
  .route(
    { method: 'get', path: '/:id/current-position', summary: 'Vị trí GPS mới nhất', roles: [...ALL], params: IdParams },
    vehiclesController.currentPosition,
  )
  .route(
    {
      method: 'get',
      path: '/:id/journeys',
      summary: 'Các chuyến xe của phương tiện trong khoảng thời gian',
      roles: [...ALL],
      params: IdParams,
      query: journeysQuery,
    },
    vehiclesController.journeys,
  )
  .route(
    {
      method: 'post',
      path: '/:id/assign-driver',
      summary: 'Phân công / gỡ tài xế hiện tại của xe',
      roles: [...OPS],
      params: IdParams,
      body: assignDriverSchema,
    },
    vehiclesController.assignDriver,
  )
  .route(
    { method: 'get', path: '/:id/assignments', summary: 'Lịch sử phân công tài xế', roles: [...OPS], params: IdParams },
    vehiclesController.assignments,
  );
