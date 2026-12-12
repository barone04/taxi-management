import {
  CarOutlined,
  CheckCircleOutlined,
  CloseCircleOutlined,
  DashboardOutlined,
  DisconnectOutlined,
  DollarOutlined,
  IdcardOutlined,
  NodeIndexOutlined,
  RocketOutlined,
  ThunderboltOutlined,
} from '@ant-design/icons';
import { useQuery } from '@tanstack/react-query';
import { Card, Col, Row, Table } from 'antd';
import { useState } from 'react';
import { reportsApi } from '../api/reports';
import { tripsApi } from '../api/trips';
import { ChartCard, DriverTripsChart, RevenueChart, StatusPie, TripsSeriesChart, UtilizationChart, VehicleDistanceChart } from '../components/charts';
import { PageHeader } from '../components/PageHeader';
import { QueryState } from '../components/QueryState';
import { defaultRange, RangeFilter, rangeQuery, type Range } from '../components/RangeFilter';
import { StatCard } from '../components/StatCard';
import { TripStatusTag } from '../components/StatusTag';
import { useAuth } from '../features/auth/AuthProvider';
import { DriverHome } from '../features/trips/DriverHome';
import { TripActions } from '../features/trips/TripActions';
import { TripDetailDrawer } from '../features/trips/TripDetailDrawer';
import type { Trip } from '../types';
import { fmtDateTime, fmtDistance, fmtMoney, fmtNumber } from '../utils/format';

export default function DashboardPage() {
  const { user } = useAuth();
  if (user?.role === 'DRIVER') return <DriverHome />;
  return <OpsDashboard admin={user?.role === 'ADMIN'} />;
}

function OpsDashboard({ admin }: { admin: boolean }) {
  const [range, setRange] = useState<Range>(defaultRange);
  const q = rangeQuery(range);
  const overview = useQuery({ queryKey: ['reports', 'overview', q], queryFn: () => reportsApi.overview(q), refetchInterval: 30_000 });
  const trips = useQuery({ queryKey: ['reports', 'trips', q], queryFn: () => reportsApi.trips(q), enabled: admin });
  const revenue = useQuery({ queryKey: ['reports', 'revenue', q], queryFn: () => reportsApi.revenue(q), enabled: admin });
  const vehicles = useQuery({ queryKey: ['reports', 'vehicles', q], queryFn: () => reportsApi.vehicles(q), enabled: admin });
  const drivers = useQuery({ queryKey: ['reports', 'drivers', q], queryFn: () => reportsApi.drivers(q), enabled: admin });
  const o = overview.data;
  const L = overview.isLoading;

  return (
    <div>
      <PageHeader title="Tổng quan" subtitle="Số liệu thời gian thực từ cơ sở dữ liệu" extra={<RangeFilter value={range} onChange={setRange} showGroupBy={admin} />} />
      {overview.error ? (
        <QueryState error={overview.error} onRetry={() => overview.refetch()}>{null}</QueryState>
      ) : (
        <Row gutter={[12, 12]}>
          {[
            { t: 'Tổng số phương tiện', v: o?.totalVehicles, i: <CarOutlined />, c: '#1d4ed8' },
            { t: 'Xe đang hoạt động', v: o?.activeVehicles, i: <ThunderboltOutlined />, c: '#16a34a' },
            { t: 'Xe đang chạy chuyến', v: o?.onTripVehicles, i: <RocketOutlined />, c: '#0ea5e9' },
            { t: 'Xe mất kết nối', v: o?.disconnectedVehicles, i: <DisconnectOutlined />, c: '#dc2626' },
            { t: 'Tổng số tài xế', v: o?.totalDrivers, i: <IdcardOutlined />, c: '#7c3aed' },
            { t: 'Tổng số chuyến', v: o?.totalTrips, i: <NodeIndexOutlined />, c: '#334155' },
            { t: 'Chuyến hoàn thành', v: o?.completedTrips, i: <CheckCircleOutlined />, c: '#16a34a' },
            { t: 'Chuyến bị hủy', v: o?.cancelledTrips, i: <CloseCircleOutlined />, c: '#dc2626' },
            { t: 'Tổng quãng đường', v: o ? fmtDistance(o.totalDistanceMeters) : undefined, i: <DashboardOutlined />, c: '#ea580c' },
            { t: 'Tổng doanh thu', v: o ? fmtMoney(o.totalRevenue) : undefined, i: <DollarOutlined />, c: '#ca8a04' },
          ].map((k) => (
            <Col xs={12} md={8} xl={4} xxl={4} key={k.t} style={{ flex: '1 1 20%' }}>
              <StatCard title={k.t} value={typeof k.v === 'number' ? fmtNumber(k.v) : k.v} icon={k.i} color={k.c} loading={L} />
            </Col>
          ))}
        </Row>
      )}

      {admin ? (
        <Row gutter={[12, 12]} className="mt-3">
          <Col xs={24} xl={16}>
            <ChartCard title="Số chuyến xe theo thời gian" loading={trips.isLoading} error={trips.error} empty={!trips.data?.series.length}>
              <TripsSeriesChart data={trips.data?.series ?? []} />
            </ChartCard>
          </Col>
          <Col xs={24} xl={8}>
            <ChartCard title="Tỷ lệ trạng thái chuyến xe" loading={trips.isLoading} error={trips.error} empty={!trips.data?.statusBreakdown.length}>
              <StatusPie data={trips.data?.statusBreakdown ?? []} />
            </ChartCard>
          </Col>
          <Col xs={24} xl={12}>
            <ChartCard title="Doanh thu theo thời gian" loading={revenue.isLoading} error={revenue.error} empty={!revenue.data?.series.length}>
              <RevenueChart data={revenue.data?.series ?? []} />
            </ChartCard>
          </Col>
          <Col xs={24} xl={12}>
            <ChartCard title="Quãng đường theo phương tiện" loading={vehicles.isLoading} error={vehicles.error} empty={!vehicles.data?.items.length}>
              <VehicleDistanceChart data={vehicles.data?.items ?? []} />
            </ChartCard>
          </Col>
          <Col xs={24} xl={12}>
            <ChartCard title="Số chuyến theo tài xế" loading={drivers.isLoading} error={drivers.error} empty={!drivers.data?.items.length}>
              <DriverTripsChart data={drivers.data?.items ?? []} />
            </ChartCard>
          </Col>
          <Col xs={24} xl={12}>
            <ChartCard
              title="Tỷ lệ sử dụng phương tiện"
              extra={vehicles.data && <span className="text-xs text-slate-500">TB: {fmtNumber(vehicles.data.averageUtilizationPercent, 2)}%</span>}
              loading={vehicles.isLoading}
              error={vehicles.error}
              empty={!vehicles.data?.items.length}
            >
              <UtilizationChart data={vehicles.data?.items ?? []} />
            </ChartCard>
          </Col>
        </Row>
      ) : (
        <ActiveTrips />
      )}
    </div>
  );
}

function ActiveTrips() {
  const [open, setOpen] = useState<string | null>(null);
  const q = useQuery({
    queryKey: ['trips', 'active'],
    queryFn: () => tripsApi.list({ status: 'PENDING,ASSIGNED,IN_PROGRESS', pageSize: 50, sortBy: 'requestedAt', sortOrder: 'desc' }),
    refetchInterval: 15_000,
  });
  return (
    <Card title="Chuyến xe đang xử lý" size="small" className="mt-3">
      <Table<Trip>
        rowKey="id"
        size="small"
        loading={q.isLoading}
        dataSource={q.data?.items}
        pagination={false}
        scroll={{ x: 800 }}
        onRow={(r) => ({ onClick: () => setOpen(r.id), style: { cursor: 'pointer' } })}
        locale={{ emptyText: 'Không có chuyến đang xử lý' }}
        columns={[
          { title: 'Mã chuyến', dataIndex: 'tripCode' },
          { title: 'Trạng thái', dataIndex: 'status', render: (s) => <TripStatusTag status={s} /> },
          { title: 'Xe', render: (_, r) => r.vehicle?.licensePlate ?? '—' },
          { title: 'Tài xế', render: (_, r) => r.driver?.fullName ?? '—' },
          { title: 'Điểm đón', dataIndex: 'pickupAddress', ellipsis: true },
          { title: 'Tạo lúc', dataIndex: 'requestedAt', render: (v) => fmtDateTime(v) },
          { title: '', render: (_, r) => <TripActions trip={r} /> },
        ]}
      />
      <TripDetailDrawer tripId={open} onClose={() => setOpen(null)} />
    </Card>
  );
}
