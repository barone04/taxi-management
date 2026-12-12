import { Card } from 'antd';
import type { ReactNode } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { DriverReportItem, RevenueReport, TripsReport, VehicleReportItem } from '../api/reports';
import { TRIP_STATUS } from '../utils/constants';
import { fmtMoney, fmtNumber } from '../utils/format';
import { QueryState } from './QueryState';
import type { TripStatus } from '../types';

const STATUS_HEX: Record<string, string> = {
  PENDING: '#94a3b8',
  ASSIGNED: '#eab308',
  IN_PROGRESS: '#3b82f6',
  COMPLETED: '#16a34a',
  CANCELLED: '#dc2626',
};
const compact = (v: number) => (Math.abs(v) >= 1e6 ? `${(v / 1e6).toFixed(1)}tr` : Math.abs(v) >= 1e3 ? `${Math.round(v / 1e3)}k` : String(v));

export function ChartCard({ title, children, loading, error, empty, extra }: { title: string; children: ReactNode; loading?: boolean; error?: unknown; empty?: boolean; extra?: ReactNode }) {
  return (
    <Card title={title} size="small" extra={extra} className="h-full">
      <QueryState loading={loading} error={error} empty={empty}>
        <div style={{ width: '100%', height: 280 }}>{children}</div>
      </QueryState>
    </Card>
  );
}

export function TripsSeriesChart({ data }: { data: TripsReport['series'] }) {
  return (
    <ResponsiveContainer>
      <BarChart data={data}>
        <CartesianGrid strokeDasharray="3 3" vertical={false} />
        <XAxis dataKey="period" tick={{ fontSize: 11 }} />
        <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
        <Tooltip />
        <Legend />
        <Bar dataKey="completed" name="Hoàn thành" stackId="a" fill="#16a34a" />
        <Bar dataKey="cancelled" name="Đã hủy" stackId="a" fill="#dc2626" />
        <Bar
          dataKey={(d: { total: number; completed: number; cancelled: number }) => d.total - d.completed - d.cancelled}
          name="Khác"
          stackId="a"
          fill="#94a3b8"
        />
      </BarChart>
    </ResponsiveContainer>
  );
}

export function RevenueChart({ data }: { data: RevenueReport['series'] }) {
  return (
    <ResponsiveContainer>
      <AreaChart data={data}>
        <defs>
          <linearGradient id="rev" x1="0" y1="0" x2="0" y2="1">
            <stop offset="5%" stopColor="#1d4ed8" stopOpacity={0.35} />
            <stop offset="95%" stopColor="#1d4ed8" stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid strokeDasharray="3 3" vertical={false} />
        <XAxis dataKey="period" tick={{ fontSize: 11 }} />
        <YAxis tickFormatter={compact} tick={{ fontSize: 11 }} />
        <Tooltip formatter={(v) => fmtMoney(Number(v))} />
        <Area type="monotone" dataKey="revenue" name="Doanh thu" stroke="#1d4ed8" fill="url(#rev)" strokeWidth={2} />
      </AreaChart>
    </ResponsiveContainer>
  );
}

export function StatusPie({ data }: { data: TripsReport['statusBreakdown'] }) {
  const rows = data.map((d) => ({ ...d, name: TRIP_STATUS[d.status as TripStatus]?.label ?? d.status }));
  return (
    <ResponsiveContainer>
      <PieChart>
        <Pie data={rows} dataKey="count" nameKey="name" innerRadius={55} outerRadius={95} paddingAngle={2} label={({ percent }) => `${((percent ?? 0) * 100).toFixed(0)}%`}>
          {rows.map((r) => (
            <Cell key={r.status} fill={STATUS_HEX[r.status] ?? '#64748b'} />
          ))}
        </Pie>
        <Tooltip />
        <Legend />
      </PieChart>
    </ResponsiveContainer>
  );
}

export function VehicleDistanceChart({ data }: { data: VehicleReportItem[] }) {
  const rows = data.slice(0, 20).map((d) => ({ name: d.licensePlate, km: Math.round(d.distanceMeters / 100) / 10 }));
  return (
    <ResponsiveContainer>
      <BarChart data={rows}>
        <CartesianGrid strokeDasharray="3 3" vertical={false} />
        <XAxis dataKey="name" tick={{ fontSize: 10 }} interval={0} angle={-35} textAnchor="end" height={60} />
        <YAxis tick={{ fontSize: 11 }} />
        <Tooltip formatter={(v) => `${fmtNumber(Number(v), 1)} km`} />
        <Bar dataKey="km" name="Quãng đường (km)" fill="#0ea5e9" radius={[4, 4, 0, 0]} />
      </BarChart>
    </ResponsiveContainer>
  );
}

export function UtilizationChart({ data }: { data: VehicleReportItem[] }) {
  const rows = [...data].sort((a, b) => b.utilizationPercent - a.utilizationPercent).slice(0, 20).map((d) => ({ name: d.licensePlate, pct: d.utilizationPercent }));
  return (
    <ResponsiveContainer>
      <BarChart data={rows} layout="vertical" margin={{ left: 20 }}>
        <CartesianGrid strokeDasharray="3 3" horizontal={false} />
        <XAxis type="number" tick={{ fontSize: 11 }} unit="%" />
        <YAxis type="category" dataKey="name" tick={{ fontSize: 10 }} width={80} />
        <Tooltip formatter={(v) => `${fmtNumber(Number(v), 2)} %`} />
        <Bar dataKey="pct" name="Tỷ lệ sử dụng" fill="#8b5cf6" radius={[0, 4, 4, 0]} />
      </BarChart>
    </ResponsiveContainer>
  );
}

export function DriverTripsChart({ data }: { data: DriverReportItem[] }) {
  const rows = data.slice(0, 20).map((d) => ({ name: d.fullName.split(' ').slice(-1)[0] + ` (${d.driverCode})`, completed: d.completedTrips, cancelled: d.cancelledTrips }));
  return (
    <ResponsiveContainer>
      <BarChart data={rows}>
        <CartesianGrid strokeDasharray="3 3" vertical={false} />
        <XAxis dataKey="name" tick={{ fontSize: 10 }} interval={0} angle={-35} textAnchor="end" height={70} />
        <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
        <Tooltip />
        <Legend />
        <Bar dataKey="completed" name="Hoàn thành" stackId="a" fill="#16a34a" />
        <Bar dataKey="cancelled" name="Đã hủy" stackId="a" fill="#dc2626" />
      </BarChart>
    </ResponsiveContainer>
  );
}
