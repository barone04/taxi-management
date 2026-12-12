import { ApiRouter, IdParams } from '../../utils/api-router';
import { trackingController } from './tracking.controller';
import { trackingListQuery, trackingOneQuery } from './tracking.schema';

export const trackingRoutes = new ApiRouter('/api/tracking', 'Tracking')
  .route(
    {
      method: 'get',
      path: '/vehicles',
      summary: 'Vị trí hiện tại của tất cả phương tiện (Live Tracking)',
      description: 'Đọc từ bảng vehicle_last_positions; kèm trạng thái tín hiệu (ONLINE / LOST / NO_DATA) theo ngưỡng cấu hình.',
      roles: ['ADMIN', 'DISPATCHER'],
      query: trackingListQuery,
    },
    trackingController.list,
  )
  .route(
    {
      method: 'get',
      path: '/vehicles/:id',
      summary: 'Theo dõi một phương tiện (vị trí + vệt di chuyển gần nhất)',
      roles: ['ADMIN', 'DISPATCHER', 'DRIVER'],
      params: IdParams,
      query: trackingOneQuery,
    },
    trackingController.getOne,
  );
