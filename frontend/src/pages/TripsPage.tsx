import { PlusOutlined, ReloadOutlined, SearchOutlined } from '@ant-design/icons';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, Card, DatePicker, Input, Select, Table } from 'antd';
import type { Dayjs } from 'dayjs';
import { useCallback, useState } from 'react';
import { tripsApi } from '../api/trips';
import { PageHeader } from '../components/PageHeader';
import { QueryState } from '../components/QueryState';
import { TripStatusTag } from '../components/StatusTag';
import { useAuth } from '../features/auth/AuthProvider';
import { TripActions } from '../features/trips/TripActions';
import { TripDetailDrawer } from '../features/trips/TripDetailDrawer';
import { TripFormModal } from '../features/trips/TripFormModal';
import { useDebounce } from '../hooks/useDebounce';
import { useSocketEvent } from '../hooks/useSocket';
import { useTableQuery } from '../hooks/useTableQuery';
import type { Trip } from '../types';
import { TRIP_STATUS } from '../utils/constants';
import { fmtDateTime, fmtDistance, fmtDuration, fmtMoney } from '../utils/format';

export default function TripsPage() {
  const { hasRole } = useAuth();
  const ops = hasRole('ADMIN', 'DISPATCHER');
  const qc = useQueryClient();
  const tq = useTableQuery('requestedAt');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<string[]>([]);
  const [range, setRange] = useState<[Dayjs, Dayjs] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const s = useDebounce(search.trim());

  const params = {
    ...tq.state,
    search: s || undefined,
    status: status.length ? status.join(',') : undefined,
    from: range?.[0].startOf('day').toISOString(),
    to: range?.[1].endOf('day').toISOString(),
  };
  const q = useQuery({ queryKey: ['trips', 'list', params], queryFn: () => tripsApi.list(params), placeholderData: keepPreviousData });

  useSocketEvent(
    'trip:updated',
    useCallback(() => qc.invalidateQueries({ queryKey: ['trips', 'list'] }), [qc]),
  );

  return (
    <div>
      <PageHeader
        title={ops ? 'Quản lý chuyến xe' : 'Chuyến xe của tôi'}
        subtitle="Tạo, phân công, theo dõi trạng thái chuyến xe"
        extra={
          <>
            <Button icon={<ReloadOutlined />} onClick={() => q.refetch()} loading={q.isFetching}>
              Làm mới
            </Button>
            {ops && (
              <Button type="primary" icon={<PlusOutlined />} onClick={() => setCreating(true)}>
                Tạo chuyến xe
              </Button>
            )}
          </>
        }
      />
      <Card size="small">
        <div className="mb-3 flex flex-wrap gap-2">
          <Input
            allowClear
            prefix={<SearchOutlined />}
            placeholder="Mã chuyến, biển số, tài xế, khách hàng, địa chỉ..."
            style={{ width: 340 }}
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              tq.resetPage();
            }}
          />
          <Select
            mode="multiple"
            allowClear
            placeholder="Trạng thái"
            style={{ minWidth: 240 }}
            value={status}
            onChange={(v) => {
              setStatus(v);
              tq.resetPage();
            }}
            options={Object.entries(TRIP_STATUS).map(([k, v]) => ({ value: k, label: v.label }))}
          />
          <DatePicker.RangePicker
            format="DD/MM/YYYY"
            value={range}
            onChange={(v) => {
              setRange(v?.[0] && v[1] ? [v[0], v[1]] : null);
              tq.resetPage();
            }}
          />
        </div>
        {q.error ? (
          <QueryState error={q.error} onRetry={() => q.refetch()}>{null}</QueryState>
        ) : (
          <Table<Trip>
            rowKey="id"
            size="middle"
            loading={q.isLoading || q.isFetching}
            dataSource={q.data?.items}
            onChange={tq.onChange as never}
            pagination={tq.pagination(q.data?.meta.total)}
            scroll={{ x: 1300 }}
            onRow={(r) => ({ onClick: () => setOpen(r.id), style: { cursor: 'pointer' } })}
            locale={{ emptyText: 'Không có chuyến xe' }}
            columns={[
              { title: 'Mã chuyến', dataIndex: 'tripCode', key: 'tripCode', sorter: true, sortOrder: tq.sortOrderOf('tripCode'), fixed: 'left', width: 160, render: (v) => <b>{v}</b> },
              { title: 'Trạng thái', dataIndex: 'status', key: 'status', sorter: true, sortOrder: tq.sortOrderOf('status'), width: 140, render: (s) => <TripStatusTag status={s} /> },
              { title: 'Xe', key: 'vehicle', width: 110, render: (_, r) => r.vehicle?.licensePlate ?? '—' },
              { title: 'Tài xế', key: 'driver', width: 170, render: (_, r) => r.driver?.fullName ?? '—' },
              { title: 'Khách hàng', key: 'customer', width: 150, render: (_, r) => r.customerName ?? '—' },
              { title: 'Điểm đón → trả', key: 'addr', ellipsis: true, render: (_, r) => `${r.pickupAddress} → ${r.dropoffAddress}` },
              { title: 'Tạo lúc', dataIndex: 'requestedAt', key: 'requestedAt', sorter: true, sortOrder: tq.sortOrderOf('requestedAt'), width: 140, render: (v) => fmtDateTime(v) },
              { title: 'Quãng đường', dataIndex: 'distanceMeters', key: 'distanceMeters', sorter: true, sortOrder: tq.sortOrderOf('distanceMeters'), width: 120, render: (v) => fmtDistance(v) },
              { title: 'Thời gian', dataIndex: 'durationSeconds', key: 'durationSeconds', sorter: true, sortOrder: tq.sortOrderOf('durationSeconds'), width: 130, render: (v) => fmtDuration(v) },
              { title: 'Cước', dataIndex: 'fareAmount', key: 'fareAmount', sorter: true, sortOrder: tq.sortOrderOf('fareAmount'), width: 120, align: 'right', render: (v) => fmtMoney(v) },
              { title: 'Thao tác', key: 'actions', fixed: 'right', width: 170, render: (_, r) => <TripActions trip={r} /> },
            ]}
          />
        )}
      </Card>
      <TripDetailDrawer tripId={open} onClose={() => setOpen(null)} />
      {creating && <TripFormModal open onClose={(t) => { setCreating(false); if (t) setOpen(t.id); }} />}
    </div>
  );
}
