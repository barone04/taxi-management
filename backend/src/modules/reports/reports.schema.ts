import { z } from 'zod';

const defaultFrom = () => new Date(Date.now() - 30 * 86_400_000);

export const reportQuery = z
  .object({
    from: z.coerce.date().default(defaultFrom),
    to: z.coerce.date().default(() => new Date()),
    groupBy: z.enum(['day', 'month']).default('day'),
  })
  .refine((v) => v.to > v.from, { message: 'Thời gian kết thúc phải sau thời gian bắt đầu', path: ['to'] })
  .refine((v) => v.to.getTime() - v.from.getTime() <= 3 * 366 * 86_400_000, { message: 'Khoảng thời gian tối đa 3 năm', path: ['from'] });

export const exportQuery = z
  .object({
    type: z.enum(['trips', 'revenue', 'vehicles', 'drivers']).default('trips'),
    from: z.coerce.date().default(defaultFrom),
    to: z.coerce.date().default(() => new Date()),
    groupBy: z.enum(['day', 'month']).default('day'),
  })
  .refine((v) => v.to > v.from, { message: 'Thời gian kết thúc phải sau thời gian bắt đầu', path: ['to'] });

export type ReportQuery = z.output<typeof reportQuery>;
export type ExportQuery = z.output<typeof exportQuery>;
