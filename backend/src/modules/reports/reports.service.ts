import { getSettings } from '../../services/settings.service';
import { toCsv } from '../../utils/csv';
import { reportsRepository } from './reports.repository';
import type { ExportQuery, ReportQuery } from './reports.schema';

export const reportsService = {
  async overview(q: ReportQuery) {
    const s = await getSettings();
    const kpi = await reportsRepository.overview(q.from, q.to, s['tracking.signalLostSeconds']);
    return { from: q.from, to: q.to, ...kpi };
  },

  async trips(q: ReportQuery) {
    const [series, statusBreakdown] = await Promise.all([
      reportsRepository.tripSeries(q.from, q.to, q.groupBy),
      reportsRepository.statusBreakdown(q.from, q.to),
    ]);
    return { from: q.from, to: q.to, groupBy: q.groupBy, series, statusBreakdown };
  },

  async revenue(q: ReportQuery) {
    const series = await reportsRepository.revenueSeries(q.from, q.to, q.groupBy);
    const total = series.reduce((a, r) => a + r.revenue, 0);
    return { from: q.from, to: q.to, groupBy: q.groupBy, totalRevenue: total, series };
  },

  async vehicles(q: ReportQuery) {
    const items = await reportsRepository.byVehicle(q.from, q.to);
    const avgUtilization = items.length ? items.reduce((a, i) => a + i.utilizationPercent, 0) / items.length : 0;
    return { from: q.from, to: q.to, averageUtilizationPercent: Math.round(avgUtilization * 100) / 100, items };
  },

  async drivers(q: ReportQuery) {
    return { from: q.from, to: q.to, items: await reportsRepository.byDriver(q.from, q.to) };
  },

  async exportCsv(q: ExportQuery): Promise<{ filename: string; csv: string }> {
    const stamp = `${q.from.toISOString().slice(0, 10)}_${q.to.toISOString().slice(0, 10)}`;
    switch (q.type) {
      case 'trips': {
        const rows = await reportsRepository.tripsForExport(q.from, q.to);
        return {
          filename: `bao-cao-chuyen-xe_${stamp}.csv`,
          csv: toCsv(
            [
              { key: 'tripCode', header: 'Mã chuyến' },
              { key: 'status', header: 'Trạng thái' },
              { key: 'licensePlate', header: 'Biển số' },
              { key: 'driverCode', header: 'Mã tài xế' },
              { key: 'driverName', header: 'Tài xế' },
              { key: 'customerName', header: 'Khách hàng' },
              { key: 'pickupAddress', header: 'Điểm đón' },
              { key: 'dropoffAddress', header: 'Điểm trả' },
              { key: 'requestedAt', header: 'Thời gian tạo' },
              { key: 'startedAt', header: 'Bắt đầu' },
              { key: 'endedAt', header: 'Kết thúc' },
              { key: 'distanceKm', header: 'Quãng đường (km)' },
              { key: 'durationMinutes', header: 'Thời gian (phút)' },
              { key: 'fareAmount', header: 'Cước phí (VND)' },
              { key: 'cancelReason', header: 'Lý do hủy' },
            ],
            rows,
          ),
        };
      }
      case 'revenue': {
        const rows = await reportsRepository.revenueSeries(q.from, q.to, q.groupBy);
        return {
          filename: `bao-cao-doanh-thu_${stamp}.csv`,
          csv: toCsv(
            [
              { key: 'period', header: 'Kỳ' },
              { key: 'trips', header: 'Số chuyến hoàn thành' },
              { key: 'distanceKm', header: 'Quãng đường (km)' },
              { key: 'revenue', header: 'Doanh thu (VND)' },
            ],
            rows.map((r) => ({ ...r, distanceKm: (r.distanceMeters / 1000).toFixed(2) })),
          ),
        };
      }
      case 'vehicles': {
        const rows = await reportsRepository.byVehicle(q.from, q.to);
        return {
          filename: `bao-cao-phuong-tien_${stamp}.csv`,
          csv: toCsv(
            [
              { key: 'vehicleCode', header: 'Mã xe' },
              { key: 'licensePlate', header: 'Biển số' },
              { key: 'status', header: 'Trạng thái' },
              { key: 'trips', header: 'Số chuyến' },
              { key: 'completedTrips', header: 'Hoàn thành' },
              { key: 'distanceKm', header: 'Quãng đường (km)' },
              { key: 'revenue', header: 'Doanh thu (VND)' },
              { key: 'utilizationPercent', header: 'Tỷ lệ sử dụng (%)' },
            ],
            rows.map((r) => ({ ...r, distanceKm: (r.distanceMeters / 1000).toFixed(2) })),
          ),
        };
      }
      case 'drivers': {
        const rows = await reportsRepository.byDriver(q.from, q.to);
        return {
          filename: `bao-cao-tai-xe_${stamp}.csv`,
          csv: toCsv(
            [
              { key: 'driverCode', header: 'Mã tài xế' },
              { key: 'fullName', header: 'Họ tên' },
              { key: 'status', header: 'Trạng thái' },
              { key: 'trips', header: 'Số chuyến' },
              { key: 'completedTrips', header: 'Hoàn thành' },
              { key: 'cancelledTrips', header: 'Đã hủy' },
              { key: 'distanceKm', header: 'Quãng đường (km)' },
              { key: 'revenue', header: 'Doanh thu (VND)' },
            ],
            rows.map((r) => ({ ...r, distanceKm: (r.distanceMeters / 1000).toFixed(2) })),
          ),
        };
      }
    }
  },
};
