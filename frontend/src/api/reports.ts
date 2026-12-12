import type { Overview } from '../types';
import { download, get } from './client';

export interface RangeQuery {
  from: string;
  to: string;
  groupBy?: 'day' | 'month';
}

export interface TripsReport {
  series: Array<{ period: string; total: number; completed: number; cancelled: number }>;
  statusBreakdown: Array<{ status: string; count: number }>;
}
export interface RevenueReport {
  totalRevenue: number;
  series: Array<{ period: string; revenue: number; trips: number; distanceMeters: number }>;
}
export interface VehicleReportItem {
  vehicleId: string;
  vehicleCode: string;
  licensePlate: string;
  status: string;
  trips: number;
  completedTrips: number;
  distanceMeters: number;
  revenue: number;
  onTripSeconds: number;
  utilizationPercent: number;
}
export interface DriverReportItem {
  driverId: string;
  driverCode: string;
  fullName: string;
  status: string;
  trips: number;
  completedTrips: number;
  cancelledTrips: number;
  distanceMeters: number;
  durationSeconds: number;
  revenue: number;
}

export const reportsApi = {
  overview: (q: RangeQuery) => get<Overview>('/reports/overview', q),
  trips: (q: RangeQuery) => get<TripsReport>('/reports/trips', q),
  revenue: (q: RangeQuery) => get<RevenueReport>('/reports/revenue', q),
  vehicles: (q: RangeQuery) => get<{ averageUtilizationPercent: number; items: VehicleReportItem[] }>('/reports/vehicles', q),
  drivers: (q: RangeQuery) => get<{ items: DriverReportItem[] }>('/reports/drivers', q),
  exportCsv: (type: 'trips' | 'revenue' | 'vehicles' | 'drivers', q: RangeQuery) =>
    download('/reports/export', { type, ...q }, `bao-cao-${type}.csv`),
};
