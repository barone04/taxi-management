import { DownloadOutlined } from '@ant-design/icons';
import { useQuery } from '@tanstack/react-query';
import { App, Button, Card, Col, Dropdown, Row, Table, Tabs } from 'antd';
import { useState } from 'react';
import { getErrorMessage } from '../api/client';
import { reportsApi, type DriverReportItem, type VehicleReportItem } from '../api/reports';
import { ChartCard, DriverTripsChart, RevenueChart, StatusPie, TripsSeriesChart, UtilizationChart, VehicleDistanceChart } from '../components/charts';
import { PageHeader } from '../components/PageHeader';
import { defaultRange, RangeFilter, rangeQuery, type Range } from '../components/RangeFilter';
import { StatCard } from '../components/StatCard';
import { fmtDistance, fmtDuration, fmtMoney, fmtNumber } from '../utils/format';

export default function ReportsPage() {
  const { message } = App.useApp();
  const [range, setRange] = useState<Range>(defaultRange);
  const q = rangeQuery(range);
  const overview = useQuery({ queryKey: ['reports', 'overview', q], queryFn: () => reportsApi.overview(q) });
  const trips = useQuery({ queryKey: ['reports', 'trips', q], queryFn: () => reportsApi.trips(q) });
  const revenue = useQuery({ queryKey: ['reports', 'revenue', q], queryFn: () => reportsApi.revenue(q) });
  const vehicles = useQuery({ queryKey: ['reports', 'vehicles', q], queryFn: () => reportsApi.vehicles(q) });
  const drivers = useQuery({ queryKey: ['reports', 'drivers', q], queryFn: () => reportsApi.drivers(q) });
  const [exporting, setExporting] = useState(false);
  const exportCsv = async (type: 'trips' | 'revenue' | 'vehicles' | 'drivers') => {
    setExporting(true);
    try {
      await reportsApi.exportCsv(type, q);
      message.success('Đã xuất báo cáo CSV');
    } catch (e) {
      message.error(getErrorMessage(e));
    } finally {
      setExporting(false);
    }
  };
  const o = overview.data;

  return (
    <div>
      <PageHeader
        title="Báo cáo thống kê"
        extra={
          <>
            <RangeFilter value={range} onChange={setRange} />
            <Dropdown menu={{ items: [
              { key: 'trips', label: 'Danh sách chuyến xe' },
              { key: 'revenue', label: 'Doanh thu theo thời gian' },
              { key: 'vehicles', label: 'Thống kê phương tiện' },
              { key: 'drivers', label: 'Thống kê tài xế' },
            ], onClick: (e) => void exportCsv(e.key as never) }}>
              <Button type="primary" icon={<DownloadOutlined />} loading={exporting}>Xuất CSV</Button>
            </Dropdown>
          </>
        }
      />
      <Row gutter={[12, 12]}>
        <Col xs={12} md={6}><StatCard title="Tổng số chuyến" value={fmtNumber(o?.totalTrips)} loading={overview.isLoading} /></Col>
        <Col xs={12} md={6}><StatCard title="Hoàn thành / Hủy" value={o ? `${fmtNumber(o.completedTrips)} / ${fmtNumber(o.cancelledTrips)}` : undefined} loading={overview.isLoading} /></Col>
        <Col xs={12} md={6}><StatCard title="Tổng quãng đường" value={o ? fmtDistance(o.totalDistanceMeters) : undefined} loading={overview.isLoading} /></Col>
        <Col xs={12} md={6}><StatCard title="Tổng doanh thu" value={o ? fmtMoney(o.totalRevenue) : undefined} loading={overview.isLoading} /></Col>
      </Row>
      <Row gutter={[12, 12]} className="mt-3">
        <Col xs={24} xl={16}><ChartCard title="Số chuyến xe theo thời gian" loading={trips.isLoading} error={trips.error} empty={!trips.data?.series.length}><TripsSeriesChart data={trips.data?.series ?? []} /></ChartCard></Col>
        <Col xs={24} xl={8}><ChartCard title="Tỷ lệ trạng thái chuyến" loading={trips.isLoading} error={trips.error} empty={!trips.data?.statusBreakdown.length}><StatusPie data={trips.data?.statusBreakdown ?? []} /></ChartCard></Col>
        <Col xs={24} xl={12}><ChartCard title="Doanh thu theo thời gian" loading={revenue.isLoading} error={revenue.error} empty={!revenue.data?.series.length}><RevenueChart data={revenue.data?.series ?? []} /></ChartCard></Col>
        <Col xs={24} xl={12}><ChartCard title="Tỷ lệ sử dụng phương tiện" loading={vehicles.isLoading} error={vehicles.error} empty={!vehicles.data?.items.length}><UtilizationChart data={vehicles.data?.items ?? []} /></ChartCard></Col>
        <Col xs={24} xl={12}><ChartCard title="Quãng đường theo phương tiện" loading={vehicles.isLoading} error={vehicles.error} empty={!vehicles.data?.items.length}><VehicleDistanceChart data={vehicles.data?.items ?? []} /></ChartCard></Col>
        <Col xs={24} xl={12}><ChartCard title="Số chuyến theo tài xế" loading={drivers.isLoading} error={drivers.error} empty={!drivers.data?.items.length}><DriverTripsChart data={drivers.data?.items ?? []} /></ChartCard></Col>
      </Row>
      <Card size="small" className="mt-3">
        <Tabs items={[
          {
            key: 'v',
            label: 'Theo phương tiện',
            children: (
              <Table<VehicleReportItem> rowKey="vehicleId" size="small" loading={vehicles.isLoading} dataSource={vehicles.data?.items} pagination={{ pageSize: 10 }} scroll={{ x: 800 }} columns={[
                { title: 'Xe', render: (_, r) => `${r.licensePlate} (${r.vehicleCode})` },
                { title: 'Số chuyến', dataIndex: 'trips', sorter: (a, b) => a.trips - b.trips },
                { title: 'Hoàn thành', dataIndex: 'completedTrips', sorter: (a, b) => a.completedTrips - b.completedTrips },
                { title: 'Quãng đường', dataIndex: 'distanceMeters', render: (v) => fmtDistance(v), sorter: (a, b) => a.distanceMeters - b.distanceMeters },
                { title: 'Thời gian chạy', dataIndex: 'onTripSeconds', render: (v) => fmtDuration(v) },
                { title: 'Tỷ lệ sử dụng', dataIndex: 'utilizationPercent', render: (v) => `${fmtNumber(v, 2)}%`, sorter: (a, b) => a.utilizationPercent - b.utilizationPercent },
                { title: 'Doanh thu', dataIndex: 'revenue', align: 'right', render: (v) => fmtMoney(v), sorter: (a, b) => a.revenue - b.revenue },
              ]} />
            ),
          },
          {
            key: 'd',
            label: 'Theo tài xế',
            children: (
              <Table<DriverReportItem> rowKey="driverId" size="small" loading={drivers.isLoading} dataSource={drivers.data?.items} pagination={{ pageSize: 10 }} scroll={{ x: 800 }} columns={[
                { title: 'Tài xế', render: (_, r) => `${r.fullName} (${r.driverCode})` },
                { title: 'Số chuyến', dataIndex: 'trips', sorter: (a, b) => a.trips - b.trips },
                { title: 'Hoàn thành', dataIndex: 'completedTrips', sorter: (a, b) => a.completedTrips - b.completedTrips },
                { title: 'Đã hủy', dataIndex: 'cancelledTrips' },
                { title: 'Quãng đường', dataIndex: 'distanceMeters', render: (v) => fmtDistance(v), sorter: (a, b) => a.distanceMeters - b.distanceMeters },
                { title: 'Thời gian lái', dataIndex: 'durationSeconds', render: (v) => fmtDuration(v) },
                { title: 'Doanh thu', dataIndex: 'revenue', align: 'right', render: (v) => fmtMoney(v), sorter: (a, b) => a.revenue - b.revenue },
              ]} />
            ),
          },
        ]} />
      </Card>
    </div>
  );
}
