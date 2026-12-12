import { z } from 'zod';

export const trackingListQuery = z.object({
  status: z.enum(['AVAILABLE', 'ON_TRIP', 'MAINTENANCE', 'OFFLINE']).optional(),
  signal: z.enum(['ONLINE', 'LOST', 'NO_DATA']).optional(),
  search: z.string().trim().max(100).optional(),
  bbox: z
    .string()
    .optional()
    .transform((v, ctx) => {
      if (!v) return undefined;
      const n = v.split(',').map(Number);
      if (n.length !== 4 || n.some((x) => !Number.isFinite(x))) {
        ctx.addIssue({ code: 'custom', message: 'bbox = minLng,minLat,maxLng,maxLat' });
        return z.NEVER;
      }
      return n as [number, number, number, number];
    })
    .describe('Khung bản đồ: minLng,minLat,maxLng,maxLat'),
});

export const trackingOneQuery = z.object({
  trailMinutes: z.coerce.number().int().min(0).max(240).default(15).describe('Lấy vệt di chuyển gần nhất (phút)'),
});

