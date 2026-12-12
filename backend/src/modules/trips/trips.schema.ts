import { z } from 'zod';
import { paginationQuery } from '../../utils/pagination';

export const TRIP_STATUSES = ['PENDING', 'ASSIGNED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'] as const;
export type TripStatusName = (typeof TRIP_STATUSES)[number];

const point = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
});
const phone = z.string().trim().regex(/^\+?[0-9]{9,15}$/, 'Số điện thoại không hợp lệ');
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Định dạng HH:mm');

export const listTripsQuery = z.object({
  ...paginationQuery,
  sortBy: z
    .enum(['requestedAt', 'startedAt', 'endedAt', 'tripCode', 'distanceMeters', 'durationSeconds', 'fareAmount', 'status'])
    .default('requestedAt'),
  tripCode: z.string().trim().max(24).optional(),
  vehicleId: z.uuid().optional(),
  licensePlate: z.string().trim().max(20).optional(),
  driverId: z.uuid().optional(),
  status: z
    .string()
    .optional()
    .transform((v, ctx) => {
      if (!v) return undefined;
      const list = v.split(',').map((s) => s.trim().toUpperCase());
      for (const s of list) {
        if (!(TRIP_STATUSES as readonly string[]).includes(s)) {
          ctx.addIssue({ code: 'custom', message: `Trạng thái không hợp lệ: ${s}` });
          return z.NEVER;
        }
      }
      return list as TripStatusName[];
    })
    .describe('Một hoặc nhiều trạng thái, phân tách bằng dấu phẩy'),
  date: z.iso.date().optional().describe('Ngày thực hiện (theo giờ Việt Nam), YYYY-MM-DD'),
  from: z.coerce.date().optional().describe('Từ thời điểm (ISO-8601)'),
  to: z.coerce.date().optional().describe('Đến thời điểm (ISO-8601)'),
  timeFrom: hhmm.optional().describe('Khung giờ trong ngày từ (HH:mm, giờ Việt Nam)'),
  timeTo: hhmm.optional().describe('Khung giờ trong ngày đến (HH:mm, giờ Việt Nam)'),
});
export type ListTripsQuery = z.output<typeof listTripsQuery>;

export const createTripSchema = z.object({
  customerName: z.string().trim().max(120).optional(),
  customerPhone: phone.optional(),
  pickupAddress: z.string().trim().min(3).max(255),
  dropoffAddress: z.string().trim().min(3).max(255),
  pickupLocation: point.optional(),
  dropoffLocation: point.optional(),
  requestedAt: z.coerce.date().optional(),
  notes: z.string().trim().max(2000).optional(),
  vehicleId: z.uuid().optional().describe('Nếu có cả vehicleId và driverId chuyến được phân công ngay'),
  driverId: z.uuid().optional(),
});
export type CreateTripInput = z.output<typeof createTripSchema>;

export const updateTripSchema = z
  .object({
    customerName: z.string().trim().max(120).nullable(),
    customerPhone: phone.nullable(),
    pickupAddress: z.string().trim().min(3).max(255),
    dropoffAddress: z.string().trim().min(3).max(255),
    pickupLocation: point.nullable(),
    dropoffLocation: point.nullable(),
    notes: z.string().trim().max(2000).nullable(),
    fareAmount: z.number().min(0).max(1e10).describe('Chỉ điều chỉnh khi chuyến đã hoàn thành (ADMIN)'),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Không có dữ liệu cập nhật');
export type UpdateTripInput = z.output<typeof updateTripSchema>;

export const assignTripSchema = z
  .object({
    vehicleId: z.uuid().optional(),
    driverId: z.uuid().optional(),
  })
  .refine((v) => v.vehicleId || v.driverId, 'Cần chọn phương tiện hoặc tài xế');

export const startTripSchema = z.object({
  startedAt: z.coerce.date().optional(),
});

export const completeTripSchema = z.object({
  endedAt: z.coerce.date().optional(),
  fareAmount: z.number().min(0).max(1e10).optional().describe('Bỏ trống để hệ thống tự tính theo bảng giá'),
  notes: z.string().trim().max(2000).optional(),
});

export const cancelTripSchema = z.object({
  reason: z.string().trim().min(3, 'Vui lòng nhập lý do hủy').max(255),
});

export const routeQuery = z.object({
  simplify: z.coerce.number().min(0).max(200).default(0).describe('Sai số (m) khi giản lược đường vẽ, 0 = không giản lược'),
  maxPoints: z.coerce.number().int().min(2).max(20000).default(5000),
});
