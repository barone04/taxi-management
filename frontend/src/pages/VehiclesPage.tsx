import { EditOutlined, PlusOutlined, SearchOutlined, StopOutlined, UserSwitchOutlined } from '@ant-design/icons';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { App, Button, Card, Col, Descriptions, Drawer, Form, Input, InputNumber, Modal, Popconfirm, Row, Select, Space, Switch, Table, Tabs, Tooltip } from 'antd';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { getErrorMessage } from '../api/client';
import { driversApi } from '../api/drivers';
import { devicesApi } from '../api/gps';
import { vehiclesApi, type VehicleInput } from '../api/vehicles';
import { PageHeader } from '../components/PageHeader';
import { QueryState } from '../components/QueryState';
import { VehicleStatusTag } from '../components/StatusTag';
import { useAuth } from '../features/auth/AuthProvider';
import { useDebounce } from '../hooks/useDebounce';
import { useTableQuery } from '../hooks/useTableQuery';
import type { Vehicle, VehicleStatus } from '../types';
import { VEHICLE_STATUS } from '../utils/constants';
import { fmtDateTime, fmtDistance, fmtNumber, fromNow } from '../utils/format';

export default function VehiclesPage() {
  const { hasRole } = useAuth();
  const admin = hasRole('ADMIN');
  const { message } = App.useApp();
  const qc = useQueryClient();
  const tq = useTableQuery('vehicleCode', 'asc');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<VehicleStatus>();
  const [inactive, setInactive] = useState(false);
  const [editing, setEditing] = useState<Vehicle | 'new' | null>(null);
  const [assigning, setAssigning] = useState<Vehicle | null>(null);
  const [detail, setDetail] = useState<string | null>(null);
  const s = useDebounce(search.trim());
  const params = { ...tq.state, search: s || undefined, status, includeDeactivated: inactive || undefined };
  const q = useQuery({ queryKey: ['vehicles', 'list', params], queryFn: () => vehiclesApi.list(params), placeholderData: keepPreviousData });

  const deactivate = useMutation({
    mutationFn: (id: string) => vehiclesApi.deactivate(id),
    onSuccess: () => {
      message.success('Đã ngừng sử dụng phương tiện');
      qc.invalidateQueries({ queryKey: ['vehicles'] });
    },
    onError: (e) => message.error(getErrorMessage(e)),
  });

  return (
    <div>
      <PageHeader
        title="Quản lý phương tiện"
        subtitle="Danh sách xe, thiết bị GPS gắn kèm, tài xế hiện tại"
        extra={admin && <Button type="primary" icon={<PlusOutlined />} onClick={() => setEditing('new')}>Thêm phương tiện</Button>}
      />
      <Card size="small">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <Input allowClear prefix={<SearchOutlined />} placeholder="Mã xe, biển số, hãng, dòng xe, tài xế..." style={{ width: 320 }} value={search} onChange={(e) => { setSearch(e.target.value); tq.resetPage(); }} />
          <Select allowClear placeholder="Trạng thái" style={{ width: 200 }} value={status} onChange={(v) => { setStatus(v); tq.resetPage(); }} options={Object.entries(VEHICLE_STATUS).map(([k, v]) => ({ value: k, label: v.label }))} />
          <span className="text-sm">Hiện xe đã ngừng sử dụng <Switch size="small" checked={inactive} onChange={setInactive} /></span>
        </div>
        {q.error ? (
          <QueryState error={q.error} onRetry={() => q.refetch()}>{null}</QueryState>
        ) : (
          <Table<Vehicle>
            rowKey="id"
            loading={q.isFetching}
            dataSource={q.data?.items}
            onChange={tq.onChange as never}
            pagination={tq.pagination(q.data?.meta.total)}
            scroll={{ x: 1200 }}
            onRow={(r) => ({ onClick: () => setDetail(r.id), style: { cursor: 'pointer', opacity: r.deactivatedAt ? 0.55 : 1 } })}
            columns={[
              { title: 'Mã xe', dataIndex: 'vehicleCode', key: 'vehicleCode', sorter: true, sortOrder: tq.sortOrderOf('vehicleCode'), width: 100, render: (v) => <b>{v}</b> },
              { title: 'Biển số', dataIndex: 'licensePlate', key: 'licensePlate', sorter: true, sortOrder: tq.sortOrderOf('licensePlate'), width: 120 },
              { title: 'Hãng / dòng', key: 'brand', sorter: true, sortOrder: tq.sortOrderOf('brand'), render: (_, r) => `${r.brand} ${r.model}` },
              { title: 'Số chỗ', dataIndex: 'seatCapacity', width: 80, align: 'center' },
              { title: 'Năm SX', dataIndex: 'manufactureYear', key: 'manufactureYear', sorter: true, sortOrder: tq.sortOrderOf('manufactureYear'), width: 90 },
              { title: 'Thiết bị GPS', key: 'gps', render: (_, r) => r.gpsDevice ? <span>{r.gpsDevice.deviceCode}<div className="text-xs text-slate-500">{r.lastPosition ? `GPS ${fromNow(r.lastPosition.recordedAt)}` : 'chưa có dữ liệu'}</div></span> : <span className="text-slate-400">Chưa gắn</span> },
              { title: 'Tài xế hiện tại', key: 'driver', render: (_, r) => r.currentDriver ? `${r.currentDriver.fullName} (${r.currentDriver.driverCode})` : <span className="text-slate-400">—</span> },
              { title: 'Trạng thái', dataIndex: 'status', key: 'status', sorter: true, sortOrder: tq.sortOrderOf('status'), width: 150, render: (v, r) => r.deactivatedAt ? <span className="text-slate-500">Ngừng sử dụng</span> : <VehicleStatusTag status={v} /> },
              {
                title: 'Thao tác',
                key: 'actions',
                fixed: 'right',
                width: 140,
                render: (_, r) =>
                  !r.deactivatedAt && (
                    <Space size={4} onClick={(e) => e.stopPropagation()}>
                      <Tooltip title="Phân công tài xế"><Button size="small" icon={<UserSwitchOutlined />} onClick={() => setAssigning(r)} /></Tooltip>
                      {admin && <Tooltip title="Sửa"><Button size="small" icon={<EditOutlined />} onClick={() => setEditing(r)} /></Tooltip>}
                      {admin && (
                        <Popconfirm title="Ngừng sử dụng phương tiện?" description="Lịch sử hành trình vẫn được giữ lại." okText="Ngừng sử dụng" okButtonProps={{ danger: true }} cancelText="Không" onConfirm={() => deactivate.mutate(r.id)}>
                          <Tooltip title="Ngừng sử dụng"><Button size="small" danger icon={<StopOutlined />} /></Tooltip>
                        </Popconfirm>
                      )}
                    </Space>
                  ),
              },
            ]}
          />
        )}
      </Card>
      {editing && <VehicleForm vehicle={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
      {assigning && <AssignDriverModal vehicle={assigning} onClose={() => setAssigning(null)} />}
      <VehicleDrawer id={detail} onClose={() => setDetail(null)} />
    </div>
  );
}

function VehicleForm({ vehicle, onClose }: { vehicle: Vehicle | null; onClose: () => void }) {
  const [form] = Form.useForm<VehicleInput>();
  const { message } = App.useApp();
  const qc = useQueryClient();
  const devices = useQuery({ queryKey: ['devices', 'free'], queryFn: () => devicesApi.list({ pageSize: 200, status: 'ACTIVE' }) });
  const m = useMutation({
    mutationFn: (v: VehicleInput) => {
      if (vehicle) {
        const { vehicleCode: _c, ...rest } = v;
        void _c;
        return vehiclesApi.update(vehicle.id, { ...rest, color: rest.color || null, gpsDeviceId: rest.gpsDeviceId ?? null });
      }
      return vehiclesApi.create({ ...v, color: v.color || undefined, gpsDeviceId: v.gpsDeviceId || undefined });
    },
    onSuccess: () => {
      message.success(vehicle ? 'Đã cập nhật phương tiện' : 'Đã thêm phương tiện');
      qc.invalidateQueries({ queryKey: ['vehicles'] });
      qc.invalidateQueries({ queryKey: ['devices'] });
      onClose();
    },
    onError: (e) => message.error(getErrorMessage(e)),
  });
  const deviceOptions = (devices.data?.items ?? [])
    .filter((d) => !d.vehicle || d.vehicle.id === vehicle?.id)
    .map((d) => ({ value: d.id, label: `${d.deviceCode} · IMEI ${d.imei}` }));
  const year = new Date().getFullYear();
  return (
    <Modal open title={vehicle ? `Sửa phương tiện ${vehicle.vehicleCode}` : 'Thêm phương tiện'} okText="Lưu" cancelText="Hủy" onCancel={onClose} onOk={() => form.submit()} confirmLoading={m.isPending} width={640} destroyOnHidden>
      <Form
        form={form}
        layout="vertical"
        onFinish={(v) => m.mutate(v)}
        initialValues={vehicle ? { ...vehicle, gpsDeviceId: vehicle.gpsDevice?.id, status: vehicle.status === 'ON_TRIP' ? undefined : vehicle.status } : { seatCapacity: 4, manufactureYear: year, status: 'AVAILABLE' }}
      >
        <Row gutter={12}>
          <Col span={12}>
            <Form.Item name="vehicleCode" label="Mã phương tiện" rules={[{ required: !vehicle, message: 'Nhập mã' }, { pattern: /^[A-Za-z0-9-]{3,20}$/, message: '3-20 ký tự A-Z, 0-9, -' }]}>
              <Input disabled={!!vehicle} placeholder="XE021" />
            </Form.Item>
          </Col>
          <Col span={12}>
            <Form.Item name="licensePlate" label="Biển số" rules={[{ required: true, message: 'Nhập biển số' }, { pattern: /^[0-9]{2}[A-Za-z]{1,2}[0-9]?-?[0-9]{3}\.?[0-9]{2}$/, message: 'VD: 51A-123.45' }]}>
              <Input placeholder="51A-123.45" />
            </Form.Item>
          </Col>
          <Col span={12}><Form.Item name="brand" label="Hãng xe" rules={[{ required: true, message: 'Nhập hãng xe' }, { max: 50 }]}><Input /></Form.Item></Col>
          <Col span={12}><Form.Item name="model" label="Dòng xe" rules={[{ required: true, message: 'Nhập dòng xe' }, { max: 50 }]}><Input /></Form.Item></Col>
          <Col span={8}><Form.Item name="seatCapacity" label="Số chỗ ngồi" rules={[{ required: true }]}><InputNumber min={2} max={50} style={{ width: '100%' }} /></Form.Item></Col>
          <Col span={8}><Form.Item name="manufactureYear" label="Năm sản xuất" rules={[{ required: true }]}><InputNumber min={1990} max={year + 1} style={{ width: '100%' }} /></Form.Item></Col>
          <Col span={8}><Form.Item name="color" label="Màu xe"><Input /></Form.Item></Col>
          <Col span={12}>
            <Form.Item name="status" label="Trạng thái">
              <Select disabled={vehicle?.status === 'ON_TRIP'} options={(['AVAILABLE', 'MAINTENANCE', 'OFFLINE'] as const).map((k) => ({ value: k, label: VEHICLE_STATUS[k].label }))} />
            </Form.Item>
          </Col>
          <Col span={12}>
            <Form.Item name="gpsDeviceId" label="Thiết bị GPS">
              <Select allowClear loading={devices.isLoading} options={deviceOptions} placeholder="Chọn thiết bị chưa gắn xe" />
            </Form.Item>
          </Col>
        </Row>
      </Form>
    </Modal>
  );
}

export function AssignDriverModal({ vehicle, onClose }: { vehicle: Vehicle; onClose: () => void }) {
  const [driverId, setDriverId] = useState<string | null>(vehicle.currentDriver?.id ?? null);
  const { message } = App.useApp();
  const qc = useQueryClient();
  const drivers = useQuery({ queryKey: ['drivers', 'active'], queryFn: () => driversApi.list({ pageSize: 200, status: 'ACTIVE', sortBy: 'fullName', sortOrder: 'asc' }) });
  const m = useMutation({
    mutationFn: () => vehiclesApi.assignDriver(vehicle.id, driverId),
    onSuccess: () => {
      message.success('Đã cập nhật phân công tài xế');
      qc.invalidateQueries({ queryKey: ['vehicles'] });
      qc.invalidateQueries({ queryKey: ['drivers'] });
      onClose();
    },
    onError: (e) => message.error(getErrorMessage(e)),
  });
  return (
    <Modal open title={`Phân công tài xế cho xe ${vehicle.licensePlate}`} okText="Lưu" cancelText="Hủy" onCancel={onClose} onOk={() => m.mutate()} confirmLoading={m.isPending} destroyOnHidden>
      <p className="mb-2 text-slate-500">Nếu tài xế đang lái xe khác, phân công cũ sẽ được đóng lại và ghi vào lịch sử.</p>
      <Select
        allowClear
        className="w-full"
        showSearch={{ optionFilterProp: 'label' }}
        value={driverId}
        onChange={(v) => setDriverId(v ?? null)}
        placeholder="Chọn tài xế (để trống để gỡ tài xế)"
        loading={drivers.isLoading}
        options={drivers.data?.items.map((d) => ({ value: d.id, label: `${d.fullName} (${d.driverCode})${d.currentVehicle ? ' · đang lái ' + d.currentVehicle.licensePlate : ''}` }))}
      />
    </Modal>
  );
}

function VehicleDrawer({ id, onClose }: { id: string | null; onClose: () => void }) {
  const nav = useNavigate();
  const v = useQuery({ queryKey: ['vehicles', 'detail', id], queryFn: () => vehiclesApi.get(id!), enabled: !!id });
  const hist = useQuery({ queryKey: ['vehicles', 'assignments', id], queryFn: () => vehiclesApi.assignments(id!), enabled: !!id });
  const d = v.data;
  return (
    <Drawer open={!!id} onClose={onClose} size={560} title={d ? `${d.licensePlate} (${d.vehicleCode})` : 'Chi tiết phương tiện'} extra={d && <Button onClick={() => nav(`/journeys?vehicleId=${d.id}`)}>Xem hành trình</Button>}>
      <QueryState loading={v.isLoading} error={v.error}>
        {d && (
          <Tabs
            items={[
              {
                key: 'info',
                label: 'Thông tin',
                children: (
                  <Descriptions
                    bordered
                    size="small"
                    column={1}
                    items={[
                      { label: 'Trạng thái', children: <VehicleStatusTag status={d.status} /> },
                      { label: 'Hãng / dòng', children: `${d.brand} ${d.model} · ${d.seatCapacity} chỗ · ${d.manufactureYear}` },
                      { label: 'Màu', children: d.color ?? '—' },
                      { label: 'Tài xế hiện tại', children: d.currentDriver ? `${d.currentDriver.fullName} (${d.currentDriver.driverCode}) · ${d.currentDriver.phone}` : '—' },
                      { label: 'Thiết bị GPS', children: d.gpsDevice ? `${d.gpsDevice.deviceCode} · IMEI ${d.gpsDevice.imei}` : 'Chưa gắn' },
                      { label: 'GPS gần nhất', children: d.lastPosition ? fmtDateTime(d.lastPosition.recordedAt, true) : '—' },
                      { label: 'Chuyến đang xử lý', children: d.activeTrip ? `${d.activeTrip.tripCode} (${d.activeTrip.status})` : '—' },
                      { label: 'Số chuyến hoàn thành', children: fmtNumber(d.stats?.completedTrips) },
                      { label: 'Tổng quãng đường', children: fmtDistance(d.stats?.totalDistanceMeters) },
                      { label: 'Ngày tạo', children: fmtDateTime(d.createdAt) },
                    ]}
                  />
                ),
              },
              {
                key: 'history',
                label: 'Lịch sử phân công',
                children: (
                  <Table
                    rowKey="id"
                    size="small"
                    loading={hist.isLoading}
                    dataSource={hist.data}
                    pagination={false}
                    columns={[
                      { title: 'Tài xế', render: (_, r) => r.driver ? `${r.driver.fullName} (${r.driver.driverCode})` : '—' },
                      { title: 'Từ', dataIndex: 'assignedAt', render: (x) => fmtDateTime(x) },
                      { title: 'Đến', dataIndex: 'unassignedAt', render: (x) => (x ? fmtDateTime(x) : <b>Hiện tại</b>) },
                      { title: 'Người phân công', render: (_, r) => r.assignedByUser?.fullName ?? '—' },
                    ]}
                  />
                ),
              },
            ]}
          />
        )}
      </QueryState>
    </Drawer>
  );
}
