import { AimOutlined, CloseOutlined, SearchOutlined, WarningOutlined } from '@ant-design/icons';
import { useQuery } from '@tanstack/react-query';
import { Alert, Badge, Button, Card, Descriptions, Empty, Grid, Input, Select, Space, Switch, Tag, Tooltip, Typography } from 'antd';
import { useEffect, useMemo, useState } from 'react';
import { Marker, Polyline, Popup, Tooltip as LTooltip, useMap } from 'react-leaflet';
import { useNavigate } from 'react-router-dom';
import { trackingApi } from '../api/tracking';
import { BaseMap, MapResizer, vehicleIcon } from '../components/map';
import { QueryState } from '../components/QueryState';
import { SignalTag, TripStatusTag, VehicleStatusTag } from '../components/StatusTag';
import { useLiveTracking } from '../features/tracking/useLiveTracking';
import { useDebounce } from '../hooks/useDebounce';
import type { SignalStatus, TrackingVehicle, VehicleStatus } from '../types';
import { SIGNAL_STATUS, VEHICLE_STATUS } from '../utils/constants';
import { fmtCoord, fmtDateTime, fmtDuration, fmtSpeed, fromNow, headingLabel } from '../utils/format';

export default function LiveTrackingPage() {
  const { query, vehicles, threshold, lastEventAt } = useLiveTracking();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<VehicleStatus | undefined>();
  const [signal, setSignal] = useState<SignalStatus | undefined>();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [follow, setFollow] = useState(true);
  const [showLabels, setShowLabels] = useState(true);
  const [panelOpen, setPanelOpen] = useState(true);
  const q = useDebounce(search.trim().toLowerCase(), 200);
  const screens = Grid.useBreakpoint();

  const filtered = useMemo(
    () =>
      vehicles.filter(
        (v) =>
          (!status || v.status === status) &&
          (!signal || v.signal.status === signal) &&
          (!q ||
            v.licensePlate.toLowerCase().includes(q) ||
            v.vehicleCode.toLowerCase().includes(q) ||
            (v.driver?.fullName ?? '').toLowerCase().includes(q) ||
            (v.driver?.driverCode ?? '').toLowerCase().includes(q)),
      ),
    [vehicles, status, signal, q],
  );
  const lost = vehicles.filter((v) => v.signal.status === 'LOST' && (v.status === 'ON_TRIP' || v.status === 'AVAILABLE'));
  const selected = vehicles.find((v) => v.vehicleId === selectedId) ?? null;
  const detail = useQuery({
    queryKey: ['tracking', 'one', selectedId],
    queryFn: () => trackingApi.one(selectedId!, 15),
    enabled: !!selectedId,
  });

  return (
    <div className="relative flex" style={{ height: 'calc(100vh - 56px)' }}>
      {panelOpen && (
        <div
          className="z-[600] flex flex-col border-r border-slate-200 bg-white"
          style={{ width: screens.md ? 360 : '100%', position: screens.md ? 'relative' : 'absolute', inset: screens.md ? undefined : 0 }}
        >
          <div className="border-b border-slate-100 p-3">
            <div className="mb-2 flex items-center justify-between">
              <Typography.Title level={5} style={{ margin: 0 }}>
                Giám sát trực tuyến
              </Typography.Title>
              <Space size={4}>
                <Tag color="green">{vehicles.filter((v) => v.signal.status === 'ONLINE').length} online</Tag>
                <Tag color="red">{vehicles.filter((v) => v.signal.status === 'LOST').length} mất TH</Tag>
                {!screens.md && <Button size="small" icon={<CloseOutlined />} onClick={() => setPanelOpen(false)} />}
              </Space>
            </div>
            <Input allowClear prefix={<SearchOutlined />} placeholder="Tìm biển số, mã xe, tài xế..." value={search} onChange={(e) => setSearch(e.target.value)} />
            <div className="mt-2 flex gap-2">
              <Select
                allowClear
                placeholder="Trạng thái xe"
                className="flex-1"
                value={status}
                onChange={setStatus}
                options={Object.entries(VEHICLE_STATUS).map(([k, v]) => ({ value: k, label: v.label }))}
              />
              <Select
                allowClear
                placeholder="Tín hiệu"
                className="flex-1"
                value={signal}
                onChange={setSignal}
                options={Object.entries(SIGNAL_STATUS).map(([k, v]) => ({ value: k, label: v.label }))}
              />
            </div>
          </div>
          {lost.length > 0 && (
            <Alert
              type="warning"
              showIcon
              icon={<WarningOutlined />}
              banner
              title={`${lost.length} xe mất tín hiệu GPS > ${fmtDuration(threshold)}`}
              description={<span className="text-xs">{lost.slice(0, 6).map((v) => v.licensePlate).join(', ')}{lost.length > 6 ? '…' : ''}</span>}
            />
          )}
          <div className="flex-1 overflow-y-auto">
            <QueryState loading={query.isLoading} error={query.error} onRetry={() => query.refetch()} empty={!filtered.length} emptyText="Không có phương tiện phù hợp">
              {filtered.map((v) => (
                <VehicleRow key={v.vehicleId} v={v} active={v.vehicleId === selectedId} onClick={() => { setSelectedId(v.vehicleId); if (!screens.md) setPanelOpen(false); }} />
              ))}
            </QueryState>
          </div>
          <div className="border-t border-slate-100 px-3 py-2 text-xs text-slate-500">
            Cảnh báo mất tín hiệu sau {fmtDuration(threshold)} · Cập nhật realtime {lastEventAt ? fromNow(new Date(lastEventAt)) : 'đang chờ'}
          </div>
        </div>
      )}

      <div className="relative flex-1">
        <BaseMap zoom={12}>
          <MapResizer dep={panelOpen} />
          <FlyTo vehicle={selected} follow={follow} />
          {filtered.filter((v) => v.position).map((v) => (
            <Marker
              key={v.vehicleId}
              position={[v.position!.lat, v.position!.lng]}
              icon={vehicleIcon(VEHICLE_STATUS[v.status].hex, v.position!.heading, {
                lost: v.signal.status !== 'ONLINE',
                selected: v.vehicleId === selectedId,
                label: showLabels ? v.licensePlate : undefined,
              })}
              eventHandlers={{ click: () => setSelectedId(v.vehicleId) }}
              zIndexOffset={v.vehicleId === selectedId ? 1000 : 0}
            >
              <LTooltip direction="top" offset={[0, -14]} className="compact">
                {v.licensePlate} · {fmtSpeed(v.position!.speedKmh)}
              </LTooltip>
            </Marker>
          ))}
          {selectedId && detail.data?.trail && detail.data.trail.length > 1 && (
            <Polyline positions={detail.data.trail.map((p) => [p.lat, p.lng])} pathOptions={{ color: '#2563eb', weight: 4, opacity: 0.6 }} />
          )}
          {selected?.position && (
            <Popup position={[selected.position.lat, selected.position.lng]} offset={[0, -12]} closeButton={false} autoPan={false}>
              <b>{selected.licensePlate}</b> · {fmtSpeed(selected.position.speedKmh)}
            </Popup>
          )}
        </BaseMap>

        <div className="absolute left-3 top-3 z-[500] flex gap-2">
          {!panelOpen && (
            <Button type="primary" onClick={() => setPanelOpen(true)}>
              Danh sách xe ({filtered.length})
            </Button>
          )}
          <Card size="small" styles={{ body: { padding: '4px 10px' } }}>
            <Space size={10} wrap>
              {Object.entries(VEHICLE_STATUS).map(([k, s]) => (
                <span key={k} className="flex items-center gap-1 text-xs">
                  <span className="inline-block h-3 w-3 rounded-full" style={{ background: s.hex }} /> {s.label}
                </span>
              ))}
              <span className="flex items-center gap-1 text-xs">
                <span className="inline-block h-3 w-3 rounded-full border-2 border-dashed border-red-600" /> Mất tín hiệu
              </span>
              <span className="text-xs">
                Nhãn <Switch size="small" checked={showLabels} onChange={setShowLabels} />
              </span>
            </Space>
          </Card>
        </div>

        {selected && (
          <SelectedCard v={selected} follow={follow} setFollow={setFollow} onClose={() => setSelectedId(null)} />
        )}
      </div>
    </div>
  );
}

function VehicleRow({ v, active, onClick }: { v: TrackingVehicle; active: boolean; onClick: () => void }) {
  return (
    <div
      onClick={onClick}
      className={`cursor-pointer border-b border-slate-100 px-3 py-2 hover:bg-slate-50 ${active ? 'bg-blue-50' : ''}`}
      role="button"
    >
      <div className="flex items-center justify-between">
        <span className="flex items-center gap-2 font-semibold">
          <Badge color={VEHICLE_STATUS[v.status].hex} />
          {v.licensePlate}
          {v.signal.status === 'LOST' && (
            <Tooltip title="Mất tín hiệu GPS">
              <WarningOutlined style={{ color: '#dc2626' }} />
            </Tooltip>
          )}
        </span>
        <span className="text-xs text-slate-500">{v.position ? fmtSpeed(v.position.speedKmh) : '—'}</span>
      </div>
      <div className="flex justify-between text-xs text-slate-500">
        <span>{v.driver?.fullName ?? 'Chưa có tài xế'}</span>
        <span>{v.position ? fromNow(v.position.recordedAt) : 'chưa có GPS'}</span>
      </div>
      {v.trip && <div className="text-xs text-blue-700">Chuyến {v.trip.tripCode}</div>}
    </div>
  );
}

function SelectedCard({ v, follow, setFollow, onClose }: { v: TrackingVehicle; follow: boolean; setFollow: (b: boolean) => void; onClose: () => void }) {
  const nav = useNavigate();
  return (
    <Card
      size="small"
      className="absolute bottom-3 right-3 z-[500] shadow-lg"
      style={{ width: 340, maxWidth: 'calc(100% - 24px)' }}
      title={
        <Space>
          <AimOutlined /> {v.licensePlate} <VehicleStatusTag status={v.status} />
        </Space>
      }
      extra={<Button size="small" type="text" icon={<CloseOutlined />} onClick={onClose} aria-label="Đóng" />}
    >
      {v.position ? (
        <Descriptions
          size="small"
          column={1}
          items={[
            { label: 'Tài xế', children: v.driver ? `${v.driver.fullName} · ${v.driver.phone ?? ''}` : '—' },
            { label: 'Tốc độ', children: fmtSpeed(v.position.speedKmh) },
            { label: 'Hướng', children: headingLabel(v.position.heading) },
            { label: 'Tọa độ', children: fmtCoord(v.position.lat, v.position.lng) },
            { label: 'GPS gần nhất', children: <>{fmtDateTime(v.position.recordedAt, true)} <SignalTag status={v.signal.status} /></> },
            {
              label: 'Chuyến hiện tại',
              children: v.trip ? (
                <span>
                  {v.trip.tripCode} <TripStatusTag status={v.trip.status} />
                  <div className="text-xs text-slate-500">{v.trip.pickupAddress} → {v.trip.dropoffAddress}</div>
                </span>
              ) : (
                '—'
              ),
            },
          ]}
        />
      ) : (
        <Empty description="Xe chưa có dữ liệu GPS" />
      )}
      <div className="mt-2 flex items-center justify-between">
        <span className="text-xs">
          Bám theo xe <Switch size="small" checked={follow} onChange={setFollow} />
        </span>
        <Button size="small" onClick={() => nav(`/journeys?vehicleId=${v.vehicleId}`)}>
          Lịch sử hành trình
        </Button>
      </div>
    </Card>
  );
}

function FlyTo({ vehicle, follow }: { vehicle: TrackingVehicle | null; follow: boolean }) {
  const map = useMap();
  const id = vehicle?.vehicleId;
  const lat = vehicle?.position?.lat;
  const lng = vehicle?.position?.lng;
  useEffect(() => {
    if (lat !== undefined && lng !== undefined) map.flyTo([lat, lng], Math.max(map.getZoom(), 15), { duration: 0.8 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
  useEffect(() => {
    if (follow && lat !== undefined && lng !== undefined) map.panTo([lat, lng], { animate: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lat, lng]);
  return null;
}
