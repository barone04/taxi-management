import { AimOutlined, CarOutlined } from '@ant-design/icons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, App, Card, Col, Descriptions, Empty, Row, Switch, Table, Typography } from 'antd';
import { useCallback, useEffect, useRef, useState } from 'react';
import { getErrorMessage } from '../../api/client';
import { gpsApi } from '../../api/gps';
import { tripsApi } from '../../api/trips';
import { PageHeader } from '../../components/PageHeader';
import { QueryState } from '../../components/QueryState';
import { TripStatusTag, VehicleStatusTag } from '../../components/StatusTag';
import { useSocketEvent } from '../../hooks/useSocket';
import type { Trip } from '../../types';
import { fmtDateTime, fmtDistance, fmtDuration, fmtMoney, fmtTime } from '../../utils/format';
import { useAuth } from '../auth/AuthProvider';
import { TripActions } from './TripActions';
import { TripDetailDrawer } from './TripDetailDrawer';

/** Home screen for drivers: assigned trips, start/finish, send GPS from the browser, own history. */
export function DriverHome() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const [open, setOpen] = useState<string | null>(null);
  const active = useQuery({
    queryKey: ['trips', 'my-active'],
    queryFn: () => tripsApi.list({ status: 'ASSIGNED,IN_PROGRESS', pageSize: 10, sortBy: 'requestedAt', sortOrder: 'asc' }),
  });
  const recent = useQuery({
    queryKey: ['trips', 'my-recent'],
    queryFn: () => tripsApi.list({ status: 'COMPLETED,CANCELLED', pageSize: 10, sortBy: 'requestedAt', sortOrder: 'desc' }),
  });
  useSocketEvent<Trip>(
    'trip:updated',
    useCallback(() => {
      qc.invalidateQueries({ queryKey: ['trips'] });
    }, [qc]),
  );
  const vehicle = user?.driver?.currentVehicle;

  return (
    <div>
      <PageHeader title={`Xin chào, ${user?.fullName}`} subtitle="Chuyến xe được phân công và lịch sử của bạn" />
      <Row gutter={[12, 12]}>
        <Col xs={24} lg={8}>
          <Card title={<><CarOutlined /> Phương tiện được phân công</>} size="small" className="h-full">
            {vehicle ? (
              <Descriptions
                column={1}
                size="small"
                items={[
                  { label: 'Biển số', children: <b>{vehicle.licensePlate}</b> },
                  { label: 'Mã xe', children: vehicle.vehicleCode },
                  { label: 'Trạng thái', children: <VehicleStatusTag status={vehicle.status} /> },
                  { label: 'Mã tài xế', children: user?.driver?.driverCode },
                ]}
              />
            ) : (
              <Empty description="Bạn chưa được phân công phương tiện" />
            )}
            {vehicle && <GpsSender />}
          </Card>
        </Col>
        <Col xs={24} lg={16}>
          <Card title="Chuyến xe hiện tại" size="small" className="h-full">
            <QueryState loading={active.isLoading} error={active.error} empty={!active.data?.items.length} emptyText="Hiện chưa có chuyến được phân công">
              <div className="flex flex-col gap-3">
                {active.data?.items.map((t) => (
                  <Card key={t.id} size="small" type="inner" title={<span>{t.tripCode} <TripStatusTag status={t.status} /></span>} extra={<TripActions trip={t} size="middle" />}>
                    <Descriptions
                      size="small"
                      column={{ xs: 1, md: 2 }}
                      items={[
                        { label: 'Đón', children: t.pickupAddress },
                        { label: 'Trả', children: t.dropoffAddress },
                        { label: 'Khách', children: [t.customerName, t.customerPhone].filter(Boolean).join(' · ') || '—' },
                        { label: 'Bắt đầu', children: fmtDateTime(t.startedAt) },
                      ]}
                    />
                  </Card>
                ))}
              </div>
            </QueryState>
          </Card>
        </Col>
        <Col span={24}>
          <Card title="Chuyến xe gần đây" size="small">
            <Table<Trip>
              rowKey="id"
              size="small"
              loading={recent.isLoading}
              dataSource={recent.data?.items}
              pagination={false}
              scroll={{ x: 700 }}
              onRow={(r) => ({ onClick: () => setOpen(r.id), style: { cursor: 'pointer' } })}
              columns={[
                { title: 'Mã chuyến', dataIndex: 'tripCode' },
                { title: 'Trạng thái', dataIndex: 'status', render: (s) => <TripStatusTag status={s} /> },
                { title: 'Bắt đầu', dataIndex: 'startedAt', render: (v) => fmtDateTime(v) },
                { title: 'Quãng đường', dataIndex: 'distanceMeters', render: (v) => fmtDistance(v) },
                { title: 'Thời gian', dataIndex: 'durationSeconds', render: (v) => fmtDuration(v) },
                { title: 'Cước', dataIndex: 'fareAmount', render: (v) => fmtMoney(v) },
              ]}
            />
          </Card>
        </Col>
      </Row>
      <TripDetailDrawer tripId={open} onClose={() => setOpen(null)} />
    </div>
  );
}

/** Driver app mode: send the browser's geolocation to the real GPS ingestion API every 5 s. */
function GpsSender() {
  const { message } = App.useApp();
  const [on, setOn] = useState(false);
  const [last, setLast] = useState<{ at: Date; lat: number; lng: number } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const latest = useRef<GeolocationPosition | null>(null);

  useEffect(() => {
    if (!on) return;
    if (!('geolocation' in navigator)) {
      setErr('Trình duyệt không hỗ trợ định vị');
      setOn(false);
      return;
    }
    const watch = navigator.geolocation.watchPosition(
      (p) => {
        latest.current = p;
        setErr(null);
      },
      (e) => setErr(e.message || 'Không lấy được vị trí'),
      { enableHighAccuracy: true, maximumAge: 2000 },
    );
    const timer = setInterval(async () => {
      const p = latest.current;
      if (!p) return;
      try {
        await gpsApi.sendPosition({
          latitude: p.coords.latitude,
          longitude: p.coords.longitude,
          speed: p.coords.speed !== null ? Math.max(0, p.coords.speed * 3.6) : undefined,
          heading: p.coords.heading !== null && !Number.isNaN(p.coords.heading) ? p.coords.heading % 360 : undefined,
          accuracy: p.coords.accuracy ?? undefined,
          altitude: p.coords.altitude ?? undefined,
          recordedAt: new Date(p.timestamp).toISOString(),
        });
        setLast({ at: new Date(), lat: p.coords.latitude, lng: p.coords.longitude });
      } catch (e) {
        setErr(getErrorMessage(e));
      }
    }, 5000);
    return () => {
      navigator.geolocation.clearWatch(watch);
      clearInterval(timer);
    };
  }, [on]);

  return (
    <div className="mt-3 rounded-lg border border-slate-200 p-3">
      <div className="flex items-center justify-between">
        <span>
          <AimOutlined /> Gửi vị trí GPS từ thiết bị này
        </span>
        <Switch
          checked={on}
          onChange={(v) => {
            setOn(v);
            if (v) message.info('Đang chia sẻ vị trí mỗi 5 giây');
          }}
        />
      </div>
      {last && (
        <Typography.Text type="secondary" className="text-xs">
          Gửi lần cuối {fmtTime(last.at)} · {last.lat.toFixed(5)}, {last.lng.toFixed(5)}
        </Typography.Text>
      )}
      {err && <Alert className="mt-2" type="warning" showIcon title={err} />}
    </div>
  );
}
