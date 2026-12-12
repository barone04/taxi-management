import { ApiRouter, IdParams } from '../../utils/api-router';
import { tripsController } from './trips.controller';
import {
  assignTripSchema,
  cancelTripSchema,
  completeTripSchema,
  createTripSchema,
  listTripsQuery,
  routeQuery,
  startTripSchema,
  updateTripSchema,
} from './trips.schema';

const OPS = ['ADMIN', 'DISPATCHER'] as const;
const ALL = ['ADMIN', 'DISPATCHER', 'DRIVER'] as const;

export const tripsRoutes = new ApiRouter('/api/trips', 'Trips')
  .route(
    {
      method: 'get',
      path: '/',
      summary: 'Danh sách / tra cứu chuyến xe',
      description:
        'Lọc theo mã chuyến, biển số, tài xế, ngày, khoảng thời gian, khung giờ trong ngày và trạng thái. Tài xế chỉ thấy chuyến của mình.',
      roles: [...ALL],
      query: listTripsQuery,
    },
    tripsController.list,
  )
  .route(
    { method: 'post', path: '/', summary: 'Tạo chuyến xe', roles: [...OPS], body: createTripSchema, successStatus: 201 },
    tripsController.create,
  )
  .route({ method: 'get', path: '/:id', summary: 'Chi tiết chuyến xe', roles: [...ALL], params: IdParams }, tripsController.get)
  .route(
    { method: 'patch', path: '/:id', summary: 'Cập nhật thông tin chuyến xe', roles: [...OPS], params: IdParams, body: updateTripSchema },
    tripsController.update,
  )
  .route(
    {
      method: 'post',
      path: '/:id/assign',
      summary: 'Phân công phương tiện và tài xế',
      description: 'Kiểm tra xung đột: xe / tài xế không được có chuyến khác đang ASSIGNED hoặc IN_PROGRESS; xe không bảo trì / ngừng hoạt động.',
      roles: [...OPS],
      params: IdParams,
      body: assignTripSchema,
    },
    tripsController.assign,
  )
  .route(
    { method: 'post', path: '/:id/start', summary: 'Bắt đầu chuyến xe', roles: [...ALL], params: IdParams, body: startTripSchema },
    tripsController.start,
  )
  .route(
    {
      method: 'post',
      path: '/:id/complete',
      summary: 'Kết thúc chuyến xe',
      description: 'Tự động tính tổng quãng đường (từ GPS), thời gian và cước phí.',
      roles: [...ALL],
      params: IdParams,
      body: completeTripSchema,
    },
    tripsController.complete,
  )
  .route(
    { method: 'post', path: '/:id/cancel', summary: 'Hủy chuyến xe (bắt buộc lý do)', roles: [...ALL], params: IdParams, body: cancelTripSchema },
    tripsController.cancel,
  )
  .route(
    {
      method: 'get',
      path: '/:id/route',
      summary: 'Hành trình GPS của chuyến (GeoJSON + điểm phát lại)',
      roles: [...ALL],
      params: IdParams,
      query: routeQuery,
    },
    tripsController.route,
  )
  .route(
    { method: 'get', path: '/:id/statistics', summary: 'Thống kê hành trình của chuyến', roles: [...ALL], params: IdParams },
    tripsController.statistics,
  )
  .route(
    { method: 'get', path: '/:id/status-history', summary: 'Lịch sử trạng thái chuyến xe', roles: [...ALL], params: IdParams },
    tripsController.statusHistory,
  );
