import { ApiRouter, IdParams } from '../../utils/api-router';
import { gpsDevicesController } from './gps-devices.controller';
import { createDeviceSchema, listDevicesQuery, updateDeviceSchema } from './gps-devices.schema';

const ADMIN = ['ADMIN'] as const;

export const gpsDevicesRoutes = new ApiRouter('/api/gps-devices', 'GPS Devices')
  .route({ method: 'get', path: '/', summary: 'Danh sách thiết bị GPS', roles: [...ADMIN], query: listDevicesQuery }, gpsDevicesController.list)
  .route(
    {
      method: 'post',
      path: '/',
      summary: 'Đăng ký thiết bị GPS',
      description: 'API key chỉ được trả về MỘT lần trong response; hệ thống chỉ lưu SHA-256 của key.',
      roles: [...ADMIN],
      body: createDeviceSchema,
      successStatus: 201,
    },
    gpsDevicesController.create,
  )
  .route({ method: 'get', path: '/:id', summary: 'Chi tiết thiết bị', roles: [...ADMIN], params: IdParams }, gpsDevicesController.get)
  .route(
    { method: 'patch', path: '/:id', summary: 'Cập nhật / gắn thiết bị vào xe', roles: [...ADMIN], params: IdParams, body: updateDeviceSchema },
    gpsDevicesController.update,
  )
  .route(
    { method: 'post', path: '/:id/rotate-key', summary: 'Cấp lại API key (key cũ mất hiệu lực)', roles: [...ADMIN], params: IdParams },
    gpsDevicesController.rotateKey,
  )
  .route(
    { method: 'delete', path: '/:id', summary: 'Thu hồi thiết bị (vô hiệu hóa API key)', roles: [...ADMIN], params: IdParams },
    gpsDevicesController.remove,
  );
