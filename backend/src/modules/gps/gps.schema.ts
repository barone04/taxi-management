import { z } from 'zod';

export const gpsPointSchema = z.object({
  vehicleId: z.uuid().optional().describe('Tùy chọn; nếu có phải khớp phương tiện gắn thiết bị / tài xế'),
  deviceId: z.string().max(64).optional().describe('Mã thiết bị (device_code) hoặc UUID, tùy chọn'),
  tripId: z.uuid().optional().describe('Gợi ý chuyến xe; hệ thống tự liên kết theo phương tiện + thời điểm'),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  speed: z.number().min(0).max(400).optional().describe('km/h'),
  heading: z
    .number()
    .min(0)
    .max(360)
    .optional()
    .transform((v) => (v === undefined ? v : v % 360))
    .describe('Độ, 0 = Bắc'),
  altitude: z.number().min(-500).max(10000).optional().describe('m'),
  accuracy: z.number().min(0).max(10000).optional().describe('Sai số (m)'),
  recordedAt: z.coerce.date().describe('Thời điểm thiết bị ghi nhận (GPS timestamp, ISO-8601)'),
});
export type GpsPointInput = z.output<typeof gpsPointSchema>;

export const gpsBatchSchema = z.object({
  points: z.array(gpsPointSchema).min(1).max(1000),
});

export const historyQuery = z.object({
  from: z.coerce.date(),
  to: z.coerce.date(),
  simplify: z.coerce.number().min(0).max(500).default(5),
  maxPoints: z.coerce.number().int().min(2).max(20000).default(5000),
  format: z.enum(['journey', 'raw']).default('journey'),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(5000).default(1000),
});
