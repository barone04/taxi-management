import { SearchOutlined } from '@ant-design/icons';
import { useQuery } from '@tanstack/react-query';
import { Alert, Button, Card, Checkbox, Col, DatePicker, Empty, Form, Input, Row, Select, Space, Table, Tabs, TimePicker, Typography } from 'antd';
import type { Dayjs } from 'dayjs';
import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { driversApi } from '../api/drivers';
import { gpsApi } from '../api/gps';
import { settingsApi } from '../api/admin';
import { tripsApi, type TripQuery } from '../api/trips';
import { vehiclesApi } from '../api/vehicles';
import { PageHeader } from '../components/PageHeader';
import { QueryState } from '../components/QueryState';
import { TripStatusTag } from '../components/StatusTag';
import { useAuth } from '../features/auth/AuthProvider';
import { JourneyMap, type MapLayers } from '../features/journey/JourneyMap';
import { JourneySummaryCard } from '../features/journey/JourneySummary';
import { PlaybackPanel } from '../features/journey/PlaybackPanel';
import { usePlayback } from '../features/journey/usePlayback';
import type { Journey, Trip } from '../types';
import { TRIP_STATUS } from '../utils/constants';
import { dayjs, fmtDateTime, fmtDistance, fmtDuration } from '../utils/format';

interface TripFilter {
  tripCode?: string;
  licensePlate?: string;
  driverId?: string;
  date?: Dayjs;
  range?: [Dayjs, Dayjs];
  timeRange?: [Dayjs, Dayjs];
  status?: string[];
}

export default function JourneyPage() {
  const { user } = useAuth();
  const ops = user?.role !== 'DRIVER';
  const [params, setParams] = useSearchParams();
  const tripId = params.get('tripId');
  const vehicleParam = params.get('vehicleId');
  const [tab, setTab] = useState(vehicleParam && ops ? 'vehicle' : 'trip');

  return (
    <div>
      <PageHeader title="Truy xuất hành trình" subtitle="Dữ liệu GPS thực tế đọc trực tiếp từ PostgreSQL / PostGIS" />
      <Tabs
        activeKey={tab}
        onChange={setTab}
        items={[
          { key: 'trip', label: 'Theo chuyến xe', children: <TripJourney tripId={tripId} onSelect={(id) => setParams(id ? { tripId: id } : {})} ops={ops} /> },
          ...(ops ? [{ key: 'vehicle', label: 'Theo phương tiện & khoảng thời gian', children: <VehicleJourney initialVehicleId={vehicleParam} /> }] : []),
        ]}
      />
    </div>
  );
}

function TripJourney({ tripId, onSelect, ops }: { tripId: string | null; onSelect: (id: string | null) => void; ops: boolean }) {
  const [form] = Form.useForm<TripFilter>();
  const [filter, setFilter] = useState<TripQuery>({ status: 'COMPLETED,IN_PROGRESS,CANCELLED' });
  const [page, setPage] = useState({ page: 1, pageSize: 10 });
  const drivers = useQuery({ queryKey: ['drivers', 'options'], queryFn: () => driversApi.list({ pageSize: 200, sortBy: 'fullName', sortOrder: 'asc' }), enabled: ops });
  const trips = useQuery({
    queryKey: ['trips', 'journey-search', filter, page],
    queryFn: () => tripsApi.list({ ...filter, ...page, sortBy: 'startedAt', sortOrder: 'desc' }),
  });

  const submit = (v: TripFilter) => {
    setPage((p) => ({ ...p, page: 1 }));
    setFilter({
      tripCode: v.tripCode?.trim() || undefined,
      licensePlate: v.licensePlate?.trim() || undefined,
      driverId: v.driverId,
      date: v.date?.format('YYYY-MM-DD'),
      from: v.range?.[0]?.toISOString(),
      to: v.range?.[1]?.toISOString(),
      timeFrom: v.timeRange?.[0]?.format('HH:mm'),
      timeTo: v.timeRange?.[1]?.format('HH:mm'),
      status: v.status?.length ? v.status.join(',') : undefined,
    });
  };

  return (
    <Row gutter={[12, 12]}>
      <Col span={24}>
        <Card size="small">
          <Form form={form} layout="vertical" onFinish={submit} initialValues={{ status: ['COMPLETED', 'IN_PROGRESS', 'CANCELLED'] }}>
            <Row gutter={12}>
              <Col xs={24} sm={12} lg={4}>
                <Form.Item name="tripCode" label="Mã chuyến">
                  <Input placeholder="TR..." allowClear />
                </Form.Item>
              </Col>
              <Col xs={24} sm={12} lg={4}>
                <Form.Item name="licensePlate" label="Biển số xe">
                  <Input placeholder="51A-..." allowClear />
                </Form.Item>
              </Col>
              {ops && (
                <Col xs={24} sm={12} lg={4}>
                  <Form.Item name="driverId" label="Tài xế">
                    <Select allowClear showSearch={{ optionFilterProp: 'label' }} loading={drivers.isLoading} options={drivers.data?.items.map((d) => ({ value: d.id, label: `${d.fullName} (${d.driverCode})` }))} />
                  </Form.Item>
                </Col>
              )}
              <Col xs={24} sm={12} lg={3}>
                <Form.Item name="date" label="Ngày thực hiện">
                  <DatePicker format="DD/MM/YYYY" style={{ width: '100%' }} />
                </Form.Item>
              </Col>
              <Col xs={24} sm={12} lg={5}>
                <Form.Item name="range" label="Từ ngày – đến ngày">
                  <DatePicker.RangePicker showTime={{ format: 'HH:mm' }} format="DD/MM/YYYY HH:mm" style={{ width: '100%' }} />
                </Form.Item>
              </Col>
              <Col xs={24} sm={12} lg={4}>
                <Form.Item name="timeRange" label="Khung giờ trong ngày">
                  <TimePicker.RangePicker format="HH:mm" style={{ width: '100%' }} />
                </Form.Item>
              </Col>
              <Col xs={24} sm={16} lg={8}>
                <Form.Item name="status" label="Trạng thái">
                  <Select mode="multiple" allowClear options={Object.entries(TRIP_STATUS).map(([k, v]) => ({ value: k, label: v.label }))} />
                </Form.Item>
              </Col>
              <Col xs={24} sm={8} lg={4} className="flex items-end">
                <Form.Item className="w-full">
                  <Space>
                    <Button type="primary" htmlType="submit" icon={<SearchOutlined />}>
                      Tra cứu
                    </Button>
                    <Button onClick={() => { form.resetFields(); form.submit(); }}>Đặt lại</Button>
                  </Space>
                </Form.Item>
              </Col>
            </Row>
          </Form>
        </Card>
      </Col>
      <Col xs={24} xl={tripId ? 7 : 24}>
        <Card size="small" title={`Kết quả (${trips.data?.meta.total ?? 0})`}>
          <Table<Trip>
            rowKey="id"
            size="small"
            loading={trips.isLoading}
            dataSource={trips.data?.items}
            scroll={{ x: tripId ? 420 : 900 }}
            rowClassName={(r) => (r.id === tripId ? 'ant-table-row-selected' : '')}
            onRow={(r) => ({ onClick: () => onSelect(r.id), style: { cursor: 'pointer' } })}
            pagination={{
              current: page.page,
              pageSize: page.pageSize,
              total: trips.data?.meta.total,
              size: 'small',
              showSizeChanger: !tripId,
              onChange: (p, s) => setPage({ page: p, pageSize: s }),
            }}
            columns={[
              { title: 'Mã chuyến', dataIndex: 'tripCode', render: (v, r) => <div><b>{v}</b><div className="text-xs text-slate-500">{r.vehicle?.licensePlate} · {r.driver?.fullName}</div></div> },
              { title: 'Trạng thái', dataIndex: 'status', render: (s) => <TripStatusTag status={s} /> },
              { title: 'Bắt đầu', dataIndex: 'startedAt', render: (v) => fmtDateTime(v) },
              ...(tripId
                ? []
                : [
                    { title: 'Điểm đón', dataIndex: 'pickupAddress', ellipsis: true },
                    { title: 'Điểm trả', dataIndex: 'dropoffAddress', ellipsis: true },
                    { title: 'Quãng đường', dataIndex: 'distanceMeters', render: (v: number | null) => fmtDistance(v) },
                    { title: 'Thời gian', dataIndex: 'durationSeconds', render: (v: number | null) => fmtDuration(v) },
                  ]),
            ]}
          />
        </Card>
      </Col>
      {tripId && (
        <Col xs={24} xl={17}>
          <TripRouteView tripId={tripId} onClose={() => onSelect(null)} />
        </Col>
      )}
    </Row>
  );
}

function TripRouteView({ tripId, onClose }: { tripId: string; onClose: () => void }) {
  const route = useQuery({ queryKey: ['trip', tripId, 'route'], queryFn: () => tripsApi.route(tripId, 3, 5000) });
  const t = route.data?.trip;
  return (
    <QueryState loading={route.isLoading} error={route.error} onRetry={() => route.refetch()} rows={10}>
      {route.data && (
        <JourneyView
          journey={route.data.journey}
          fitKey={tripId}
          tripDurationSeconds={t?.durationSeconds}
          header={
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Space wrap>
                <Typography.Text strong>Chuyến {t?.tripCode}</Typography.Text>
                {t && <TripStatusTag status={t.status} />}
                <span className="text-slate-500">
                  {t?.vehicle?.licensePlate} · {t?.driver?.fullName} · {t?.pickupAddress} → {t?.dropoffAddress}
                </span>
              </Space>
              <Button size="small" onClick={onClose}>
                Đóng
              </Button>
            </div>
          }
        />
      )}
    </QueryState>
  );
}

function VehicleJourney({ initialVehicleId }: { initialVehicleId: string | null }) {
  const [vehicleId, setVehicleId] = useState<string | undefined>(initialVehicleId ?? undefined);
  const [range, setRange] = useState<[Dayjs, Dayjs]>([dayjs().subtract(1, 'day').startOf('hour'), dayjs()]);
  const [submitted, setSubmitted] = useState<{ vehicleId: string; from: string; to: string } | null>(
    initialVehicleId ? { vehicleId: initialVehicleId, from: dayjs().subtract(1, 'day').toISOString(), to: dayjs().toISOString() } : null,
  );
  const vehicles = useQuery({ queryKey: ['vehicles', 'options'], queryFn: () => vehiclesApi.list({ pageSize: 200, sortBy: 'vehicleCode', sortOrder: 'asc', includeDeactivated: true }) });
  const history = useQuery({
    queryKey: ['gps-history', submitted],
    queryFn: () => gpsApi.history(submitted!.vehicleId, submitted!.from, submitted!.to, 5, 6000),
    enabled: !!submitted,
  });

  return (
    <Row gutter={[12, 12]}>
      <Col span={24}>
        <Card size="small">
          <div className="flex flex-wrap items-end gap-3">
            <div>
              <div className="mb-1 text-sm">Phương tiện</div>
              <Select
                style={{ width: 280 }}
                showSearch={{ optionFilterProp: 'label' }}
                placeholder="Chọn biển số"
                value={vehicleId}
                onChange={setVehicleId}
                loading={vehicles.isLoading}
                options={vehicles.data?.items.map((v) => ({ value: v.id, label: `${v.licensePlate} (${v.vehicleCode})${v.currentDriver ? ' · ' + v.currentDriver.fullName : ''}` }))}
              />
            </div>
            <div>
              <div className="mb-1 text-sm">Khoảng thời gian (tối đa 31 ngày)</div>
              <DatePicker.RangePicker showTime={{ format: 'HH:mm' }} format="DD/MM/YYYY HH:mm" value={range} allowClear={false} onChange={(v) => v?.[0] && v[1] && setRange([v[0], v[1]])} />
            </div>
            <Button
              type="primary"
              icon={<SearchOutlined />}
              disabled={!vehicleId}
              onClick={() => vehicleId && setSubmitted({ vehicleId, from: range[0].toISOString(), to: range[1].toISOString() })}
            >
              Truy xuất
            </Button>
          </div>
        </Card>
      </Col>
      <Col span={24}>
        {!submitted ? (
          <Card>
            <Empty description="Chọn phương tiện và khoảng thời gian để truy xuất hành trình" />
          </Card>
        ) : (
          <QueryState loading={history.isLoading} error={history.error} onRetry={() => history.refetch()} rows={10}>
            {history.data && (
              <>
                {history.data.trips.length > 0 && (
                  <Alert
                    className="mb-3"
                    type="info"
                    showIcon
                    title={`${history.data.trips.length} chuyến xe trong khoảng thời gian`}
                    description={<span className="text-xs">{history.data.trips.slice(0, 12).map((t) => `${t.tripCode} (${TRIP_STATUS[t.status as keyof typeof TRIP_STATUS]?.label ?? t.status})`).join(' · ')}</span>}
                  />
                )}
                <JourneyView
                  journey={history.data.journey}
                  fitKey={JSON.stringify(submitted)}
                  header={<Typography.Text strong>Hành trình xe {history.data.vehicle.licensePlate} · {fmtDateTime(history.data.from)} → {fmtDateTime(history.data.to)}</Typography.Text>}
                />
              </>
            )}
          </QueryState>
        )}
      </Col>
    </Row>
  );
}

function JourneyView({ journey, fitKey, header, tripDurationSeconds }: { journey: Journey; fitKey: string; header: React.ReactNode; tripDurationSeconds?: number | null }) {
  const settings = useQuery({ queryKey: ['settings'], queryFn: settingsApi.list, staleTime: 300_000 });
  const gapSeconds = settings.data?.find((s) => s.key === 'journey.signalGapSeconds')?.value ?? 60;
  const pb = usePlayback(journey.points, gapSeconds);
  const [layers, setLayers] = useState<MapLayers>({ points: false, arrows: true, stops: true, anomalies: false });
  const opts = useMemo(
    () => [
      { label: 'Hướng di chuyển', value: 'arrows' },
      { label: 'Điểm dừng', value: 'stops' },
      { label: 'Điểm GPS', value: 'points' },
      { label: 'Điểm bị loại', value: 'anomalies' },
    ],
    [],
  );
  useEffect(() => pb.pause(), [fitKey]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!journey.points.length) {
    return (
      <Card size="small" title={header}>
        <Empty description="Không có dữ liệu GPS trong khoảng thời gian này" />
      </Card>
    );
  }
  return (
    <Row gutter={[12, 12]}>
      <Col xs={24} xxl={17}>
        <Card size="small" title={header} styles={{ body: { padding: 0 } }}>
          <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 px-3 py-2 text-xs">
            <Checkbox.Group
              options={opts}
              value={Object.entries(layers).filter(([, v]) => v).map(([k]) => k)}
              onChange={(v) => setLayers({ points: v.includes('points'), arrows: v.includes('arrows'), stops: v.includes('stops'), anomalies: v.includes('anomalies') })}
            />
            <span className="ml-auto flex items-center gap-3 text-slate-600">
              <span><span className="inline-block h-1 w-6 align-middle" style={{ background: '#2563eb' }} /> Thực tế</span>
              <span><span className="inline-block w-6 align-middle" style={{ borderTop: '3px dashed #dc2626' }} /> Ước tính (mất tín hiệu)</span>
              <span><span className="inline-block h-1 w-6 align-middle" style={{ background: '#16a34a' }} /> Đã phát</span>
            </span>
          </div>
          <div style={{ height: 520 }}>
            <JourneyMap journey={journey} frame={pb.frame} layers={layers} fitKey={fitKey} onPointClick={pb.seek} />
          </div>
          {journey.display.downsampled && (
            <div className="px-3 py-1 text-xs text-slate-500">Hiển thị {journey.display.returnedPoints} điểm (đã giản lược để hiển thị; dữ liệu gốc không thay đổi).</div>
          )}
        </Card>
      </Col>
      <Col xs={24} xxl={7}>
        <JourneySummaryCard s={journey.summary} tripDurationSeconds={tripDurationSeconds} />
      </Col>
      <Col span={24}>
        <PlaybackPanel journey={journey} pb={pb} />
      </Col>
    </Row>
  );
}
