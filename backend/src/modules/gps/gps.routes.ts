import { gpsLimiter } from '../../middlewares/rate-limit.middleware';
import { ApiRouter, IdParams } from '../../utils/api-router';
import { gpsController } from './gps.controller';
import { gpsBatchSchema, gpsPointSchema, historyQuery } from './gps.schema';

export const gpsRoutes = new ApiRouter('/api/gps', 'GPS')
  .route(
    {
      method: 'post',
      path: '/positions',
      summary: 'Gửi một điểm GPS',
      description:
        'Xác thực bằng `X-API-Key` của thiết bị GPS, hoặc JWT của tài xế (ứng dụng tài xế). ' +
        'Trả về 201 khi lưu mới, 200 khi điểm đã tồn tại (trùng vehicle + recordedAt).',
      auth: 'userOrDevice',
      roles: ['DRIVER'],
      body: gpsPointSchema,
      middlewares: [gpsLimiter],
      successStatus: 201,
    },
    gpsController.single,
  )
  .route(
    {
      method: 'post',
      path: '/positions/batch',
      summary: 'Gửi nhiều điểm GPS (tối đa 1000)',
      description: 'Chấp nhận dữ liệu không theo thứ tự thời gian và dữ liệu trùng lặp; trả về số điểm nhận / trùng / bị từ chối.',
      auth: 'userOrDevice',
      roles: ['DRIVER'],
      body: gpsBatchSchema,
      middlewares: [gpsLimiter],
      successStatus: 201,
    },
    gpsController.batch,
  )
  .route(
    {
      method: 'get',
      path: '/vehicles/:id/history',
      summary: 'Lịch sử GPS của phương tiện theo khoảng thời gian',
      description: 'format=journey: hành trình đã xử lý (GeoJSON, điểm dừng, mất tín hiệu, thống kê). format=raw: dữ liệu gốc có phân trang.',
      roles: ['ADMIN', 'DISPATCHER'],
      params: IdParams,
      query: historyQuery,
    },
    gpsController.history,
  );
