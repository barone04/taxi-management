import type { z } from 'zod';
import { audit } from '../../services/audit.service';
import { ApiRouter, ok, type Ctx } from '../../utils/api-router';
import { exportQuery, reportQuery } from './reports.schema';
import { reportsService } from './reports.service';

const ADMIN = ['ADMIN'] as const;
type Q = Ctx<unknown, z.output<typeof reportQuery>, unknown>;

export const reportsController = {
  overview: async ({ query }: Q) => ok(await reportsService.overview(query)),
  trips: async ({ query }: Q) => ok(await reportsService.trips(query)),
  revenue: async ({ query }: Q) => ok(await reportsService.revenue(query)),
  vehicles: async ({ query }: Q) => ok(await reportsService.vehicles(query)),
  drivers: async ({ query }: Q) => ok(await reportsService.drivers(query)),
  async export(ctx: Ctx<unknown, z.output<typeof exportQuery>, unknown>) {
    const { filename, csv } = await reportsService.exportCsv(ctx.query);
    await audit({ userId: ctx.user?.id, action: 'EXPORT', entityType: 'report', entityId: ctx.query.type, newValue: ctx.query, ip: ctx.ip });
    ctx.res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    ctx.res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    ctx.res.send(csv);
  },
};

export const reportsRoutes = new ApiRouter('/api/reports', 'Reports')
  .route(
    {
      method: 'get',
      path: '/overview',
      summary: 'Chỉ số tổng quan (dashboard)',
      roles: ['ADMIN', 'DISPATCHER'],
      query: reportQuery,
    },
    reportsController.overview,
  )
  .route({ method: 'get', path: '/trips', summary: 'Số chuyến theo ngày/tháng + tỷ lệ trạng thái', roles: [...ADMIN], query: reportQuery }, reportsController.trips)
  .route({ method: 'get', path: '/revenue', summary: 'Doanh thu theo thời gian', roles: [...ADMIN], query: reportQuery }, reportsController.revenue)
  .route(
    { method: 'get', path: '/vehicles', summary: 'Quãng đường, doanh thu và tỷ lệ sử dụng theo phương tiện', roles: [...ADMIN], query: reportQuery },
    reportsController.vehicles,
  )
  .route({ method: 'get', path: '/drivers', summary: 'Số chuyến, quãng đường, doanh thu theo tài xế', roles: [...ADMIN], query: reportQuery }, reportsController.drivers)
  .route(
    { method: 'get', path: '/export', summary: 'Xuất báo cáo CSV', roles: [...ADMIN], query: exportQuery, produces: 'text/csv' },
    reportsController.export,
  );
