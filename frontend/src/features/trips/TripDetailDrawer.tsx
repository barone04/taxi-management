import { EditOutlined, HistoryOutlined } from '@ant-design/icons';
import { useQuery } from '@tanstack/react-query';
import { Button, Descriptions, Divider, Drawer, Space, Timeline, Typography } from 'antd';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { tripsApi } from '../../api/trips';
import { QueryState } from '../../components/QueryState';
import { TripStatusTag } from '../../components/StatusTag';
import { useAuth } from '../auth/AuthProvider';
import { TRIP_STATUS } from '../../utils/constants';
import { fmtCoord, fmtDateTime, fmtDistance, fmtDuration, fmtMoney } from '../../utils/format';
import { TripActions } from './TripActions';
import { TripFormModal } from './TripFormModal';

export function TripDetailDrawer({ tripId, onClose }: { tripId: string | null; onClose: () => void }) {
  const nav = useNavigate();
  const { hasRole } = useAuth();
  const [edit, setEdit] = useState(false);
  const trip = useQuery({ queryKey: ['trip', tripId], queryFn: () => tripsApi.get(tripId!), enabled: !!tripId });
  const history = useQuery({ queryKey: ['trip', tripId, 'history'], queryFn: () => tripsApi.history(tripId!), enabled: !!tripId });
  const t = trip.data;

  return (
    <Drawer
      open={!!tripId}
      onClose={onClose}
      size={560}
      title={t ? <Space>Chuyến {t.tripCode} <TripStatusTag status={t.status} /></Space> : 'Chi tiết chuyến xe'}
      extra={
        t && (
          <Space>
            {hasRole('ADMIN', 'DISPATCHER') && ['PENDING', 'ASSIGNED'].includes(t.status) && (
              <Button icon={<EditOutlined />} onClick={() => setEdit(true)}>
                Sửa
              </Button>
            )}
            {t.startedAt && (
              <Button type="primary" icon={<HistoryOutlined />} onClick={() => nav(`/journeys?tripId=${t.id}`)}>
                Xem hành trình
              </Button>
            )}
          </Space>
        )
      }
    >
      <QueryState loading={trip.isLoading} error={trip.error} onRetry={() => trip.refetch()}>
        {t && (
          <>
            <div className="mb-3">
              <TripActions trip={t} size="middle" />
            </div>
            <Descriptions
              column={1}
              size="small"
              bordered
              items={[
                { label: 'Phương tiện', children: t.vehicle ? `${t.vehicle.licensePlate} (${t.vehicle.vehicleCode})` : '—' },
                { label: 'Tài xế', children: t.driver ? `${t.driver.fullName} (${t.driver.driverCode}) · ${t.driver.phone ?? ''}` : '—' },
                { label: 'Khách hàng', children: [t.customerName, t.customerPhone].filter(Boolean).join(' · ') || '—' },
                { label: 'Điểm đón', children: <>{t.pickupAddress}<br /><Typography.Text type="secondary">{fmtCoord(t.pickupLocation?.lat, t.pickupLocation?.lng)}</Typography.Text></> },
                { label: 'Điểm trả', children: <>{t.dropoffAddress}<br /><Typography.Text type="secondary">{fmtCoord(t.dropoffLocation?.lat, t.dropoffLocation?.lng)}</Typography.Text></> },
                { label: 'Tạo lúc', children: fmtDateTime(t.requestedAt) },
                { label: 'Bắt đầu', children: fmtDateTime(t.startedAt) },
                { label: 'Kết thúc', children: fmtDateTime(t.endedAt) },
                { label: 'Quãng đường', children: fmtDistance(t.distanceMeters) },
                { label: 'Thời gian', children: fmtDuration(t.durationSeconds) },
                { label: 'Cước phí', children: fmtMoney(t.fareAmount) },
                ...(t.cancelReason ? [{ label: 'Lý do hủy', children: t.cancelReason }] : []),
                { label: 'Ghi chú', children: <span style={{ whiteSpace: 'pre-wrap' }}>{t.notes || '—'}</span> },
              ]}
            />
            <Divider titlePlacement="start">Lịch sử trạng thái</Divider>
            <QueryState loading={history.isLoading} error={history.error} empty={!history.data?.length}>
              <Timeline
                items={(history.data ?? []).map((h) => ({
                  color: h.newStatus === 'CANCELLED' ? 'red' : h.newStatus === 'COMPLETED' ? 'green' : 'blue',
                  content: (
                    <div>
                      <b>{TRIP_STATUS[h.newStatus].label}</b>
                      {h.previousStatus && <span className="text-slate-400"> ← {TRIP_STATUS[h.previousStatus].label}</span>}
                      <div className="text-xs text-slate-500">
                        {fmtDateTime(h.changedAt, true)} · {h.changedByUser?.fullName ?? 'Hệ thống'}
                      </div>
                      {h.reason && <div className="text-xs">{h.reason}</div>}
                    </div>
                  ),
                }))}
              />
            </QueryState>
          </>
        )}
      </QueryState>
      {edit && t && <TripFormModal open trip={t} onClose={() => setEdit(false)} />}
    </Drawer>
  );
}
