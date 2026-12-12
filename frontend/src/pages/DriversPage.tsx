import { CarOutlined, EditOutlined, PlusOutlined, SearchOutlined, StopOutlined } from '@ant-design/icons';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { App, Button, Card, Checkbox, Col, DatePicker, Descriptions, Drawer, Form, Input, Modal, Popconfirm, Row, Select, Space, Table, Tabs, Tag, Tooltip } from 'antd';
import { useState } from 'react';
import { getErrorMessage } from '../api/client';
import { driversApi, type DriverInput } from '../api/drivers';
import { tripsApi } from '../api/trips';
import { vehiclesApi } from '../api/vehicles';
import { PageHeader } from '../components/PageHeader';
import { QueryState } from '../components/QueryState';
import { DriverStatusTag, TripStatusTag } from '../components/StatusTag';
import { useAuth } from '../features/auth/AuthProvider';
import { useDebounce } from '../hooks/useDebounce';
import { useTableQuery } from '../hooks/useTableQuery';
import type { Driver, DriverStatus } from '../types';
import { DRIVER_STATUS } from '../utils/constants';
import { dayjs, fmtDate, fmtDateTime, fmtDistance, fmtMoney, fmtNumber } from '../utils/format';

export default function DriversPage() {
  const { hasRole } = useAuth();
  const admin = hasRole('ADMIN');
  const { message } = App.useApp();
  const qc = useQueryClient();
  const tq = useTableQuery('driverCode', 'asc');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<DriverStatus>();
  const [expiring, setExpiring] = useState<number>();
  const [editing, setEditing] = useState<Driver | 'new' | null>(null);
  const [assigning, setAssigning] = useState<Driver | null>(null);
  const [detail, setDetail] = useState<string | null>(null);
  const s = useDebounce(search.trim());
  const params = { ...tq.state, search: s || undefined, status, licenseExpiringWithinDays: expiring };
  const q = useQuery({ queryKey: ['drivers', 'list', params], queryFn: () => driversApi.list(params), placeholderData: keepPreviousData });
  const deactivate = useMutation({
    mutationFn: (id: string) => driversApi.deactivate(id),
    onSuccess: () => {
      message.success('Đã ngừng hoạt động tài xế');
      qc.invalidateQueries({ queryKey: ['drivers'] });
    },
    onError: (e) => message.error(getErrorMessage(e)),
  });

  return (
    <div>
      <PageHeader title="Quản lý tài xế" subtitle="Hồ sơ, giấy phép lái xe, phân công phương tiện" extra={admin && <Button type="primary" icon={<PlusOutlined />} onClick={() => setEditing('new')}>Thêm tài xế</Button>} />
      <Card size="small">
        <div className="mb-3 flex flex-wrap gap-2">
          <Input allowClear prefix={<SearchOutlined />} placeholder="Mã, họ tên, SĐT, email, số GPLX..." style={{ width: 320 }} value={search} onChange={(e) => { setSearch(e.target.value); tq.resetPage(); }} />
          <Select allowClear placeholder="Trạng thái" style={{ width: 180 }} value={status} onChange={(v) => { setStatus(v); tq.resetPage(); }} options={Object.entries(DRIVER_STATUS).map(([k, v]) => ({ value: k, label: v.label }))} />
          <Select allowClear placeholder="GPLX sắp hết hạn" style={{ width: 200 }} value={expiring} onChange={(v) => { setExpiring(v); tq.resetPage(); }} options={[{ value: 0, label: 'Đã hết hạn' }, { value: 30, label: 'Trong 30 ngày' }, { value: 90, label: 'Trong 90 ngày' }]} />
        </div>
        {q.error ? (
          <QueryState error={q.error} onRetry={() => q.refetch()}>{null}</QueryState>
        ) : (
          <Table<Driver>
            rowKey="id"
            loading={q.isFetching}
            dataSource={q.data?.items}
            onChange={tq.onChange as never}
            pagination={tq.pagination(q.data?.meta.total)}
            scroll={{ x: 1200 }}
            onRow={(r) => ({ onClick: () => setDetail(r.id), style: { cursor: 'pointer' } })}
            columns={[
              { title: 'Mã', dataIndex: 'driverCode', key: 'driverCode', sorter: true, sortOrder: tq.sortOrderOf('driverCode'), width: 90, render: (v) => <b>{v}</b> },
              { title: 'Họ và tên', dataIndex: 'fullName', key: 'fullName', sorter: true, sortOrder: tq.sortOrderOf('fullName') },
              { title: 'Điện thoại', dataIndex: 'phone', width: 120 },
              { title: 'Email', dataIndex: 'email', ellipsis: true },
              { title: 'Số GPLX', dataIndex: 'licenseNumber', width: 140 },
              { title: 'Hết hạn GPLX', dataIndex: 'licenseExpiryDate', key: 'licenseExpiryDate', sorter: true, sortOrder: tq.sortOrderOf('licenseExpiryDate'), width: 130, render: (v, r) => <span className={r.licenseExpired ? 'font-semibold text-red-600' : ''}>{fmtDate(v)}{r.licenseExpired && <Tag color="red" className="ml-1">Hết hạn</Tag>}</span> },
              { title: 'Xe được phân công', key: 'vehicle', width: 140, render: (_, r) => r.currentVehicle?.licensePlate ?? <span className="text-slate-400">—</span> },
              { title: 'Chuyến HT', dataIndex: 'totalCompletedTrips', width: 90, align: 'center' },
              { title: 'Trạng thái', dataIndex: 'status', key: 'status', sorter: true, sortOrder: tq.sortOrderOf('status'), width: 140, render: (v) => <DriverStatusTag status={v} /> },
              {
                title: 'Thao tác',
                key: 'a',
                fixed: 'right',
                width: 130,
                render: (_, r) =>
                  r.status !== 'INACTIVE' && (
                    <Space size={4} onClick={(e) => e.stopPropagation()}>
                      <Tooltip title="Phân công phương tiện"><Button size="small" icon={<CarOutlined />} onClick={() => setAssigning(r)} /></Tooltip>
                      {admin && <Tooltip title="Sửa"><Button size="small" icon={<EditOutlined />} onClick={() => setEditing(r)} /></Tooltip>}
                      {admin && (
                        <Popconfirm title="Ngừng hoạt động tài xế?" description="Tài khoản đăng nhập của tài xế cũng bị khóa." okText="Xác nhận" okButtonProps={{ danger: true }} cancelText="Không" onConfirm={() => deactivate.mutate(r.id)}>
                          <Button size="small" danger icon={<StopOutlined />} />
                        </Popconfirm>
                      )}
                    </Space>
                  ),
              },
            ]}
          />
        )}
      </Card>
      {editing && <DriverForm driver={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
      {assigning && <AssignVehicleModal driver={assigning} onClose={() => setAssigning(null)} />}
      <DriverDrawer id={detail} onClose={() => setDetail(null)} />
    </div>
  );
}

interface DriverFormValues extends Omit<DriverInput, 'licenseExpiryDate'> {
  licenseExpiryDate: ReturnType<typeof dayjs>;
  createAccount?: boolean;
  username?: string;
  password?: string;
}

function DriverForm({ driver, onClose }: { driver: Driver | null; onClose: () => void }) {
  const [form] = Form.useForm<DriverFormValues>();
  const createAccount = Form.useWatch('createAccount', form);
  const { message } = App.useApp();
  const qc = useQueryClient();
  const m = useMutation({
    mutationFn: (v: DriverFormValues) => {
      const base = {
        fullName: v.fullName,
        phone: v.phone,
        email: v.email || (driver ? null : undefined),
        licenseNumber: v.licenseNumber,
        licenseExpiryDate: v.licenseExpiryDate.format('YYYY-MM-DD'),
        status: v.status,
      };
      if (driver) return driversApi.update(driver.id, base);
      return driversApi.create({
        ...base,
        driverCode: v.driverCode,
        account: v.createAccount && v.username && v.password ? { username: v.username, password: v.password } : undefined,
      });
    },
    onSuccess: () => {
      message.success(driver ? 'Đã cập nhật tài xế' : 'Đã thêm tài xế');
      qc.invalidateQueries({ queryKey: ['drivers'] });
      onClose();
    },
    onError: (e) => message.error(getErrorMessage(e)),
  });
  return (
    <Modal open title={driver ? `Sửa tài xế ${driver.driverCode}` : 'Thêm tài xế'} okText="Lưu" cancelText="Hủy" width={640} onCancel={onClose} onOk={() => form.submit()} confirmLoading={m.isPending} destroyOnHidden>
      <Form form={form} layout="vertical" onFinish={(v) => m.mutate(v)} initialValues={driver ? { ...driver, email: driver.email ?? undefined, licenseExpiryDate: dayjs(driver.licenseExpiryDate) } : { status: 'ACTIVE' }}>
        <Row gutter={12}>
          <Col span={8}><Form.Item name="driverCode" label="Mã tài xế" rules={[{ required: !driver, message: 'Nhập mã' }, { pattern: /^[A-Za-z0-9-]{3,20}$/, message: '3-20 ký tự' }]}><Input disabled={!!driver} placeholder="TX021" /></Form.Item></Col>
          <Col span={16}><Form.Item name="fullName" label="Họ và tên" rules={[{ required: true, message: 'Nhập họ tên' }, { min: 2, max: 120 }]}><Input /></Form.Item></Col>
          <Col span={12}><Form.Item name="phone" label="Số điện thoại" rules={[{ required: true, message: 'Nhập SĐT' }, { pattern: /^\+?[0-9]{9,15}$/, message: 'SĐT không hợp lệ' }]}><Input /></Form.Item></Col>
          <Col span={12}><Form.Item name="email" label="Email" rules={[{ type: 'email', message: 'Email không hợp lệ' }]}><Input /></Form.Item></Col>
          <Col span={12}><Form.Item name="licenseNumber" label="Số giấy phép lái xe" rules={[{ required: true, message: 'Nhập số GPLX' }, { pattern: /^[A-Za-z0-9]{6,30}$/, message: '6-30 ký tự chữ/số' }]}><Input /></Form.Item></Col>
          <Col span={12}><Form.Item name="licenseExpiryDate" label="Ngày hết hạn GPLX" rules={[{ required: true, message: 'Chọn ngày' }]}><DatePicker format="DD/MM/YYYY" style={{ width: '100%' }} /></Form.Item></Col>
          <Col span={12}><Form.Item name="status" label="Trạng thái"><Select options={Object.entries(DRIVER_STATUS).map(([k, v]) => ({ value: k, label: v.label }))} /></Form.Item></Col>
        </Row>
        {!driver && (
          <>
            <Form.Item name="createAccount" valuePropName="checked"><Checkbox>Tạo tài khoản đăng nhập cho tài xế</Checkbox></Form.Item>
            {createAccount && (
              <Row gutter={12}>
                <Col span={12}><Form.Item name="username" label="Tên đăng nhập" rules={[{ required: true }, { pattern: /^[a-zA-Z0-9_.-]{3,50}$/, message: '3-50 ký tự' }]}><Input autoComplete="off" /></Form.Item></Col>
                <Col span={12}><Form.Item name="password" label="Mật khẩu" rules={[{ required: true }, { min: 8, message: 'Tối thiểu 8 ký tự' }, { pattern: /(?=.*[A-Za-z])(?=.*\d)/, message: 'Gồm chữ và số' }]}><Input.Password autoComplete="new-password" /></Form.Item></Col>
              </Row>
            )}
          </>
        )}
      </Form>
    </Modal>
  );
}

function AssignVehicleModal({ driver, onClose }: { driver: Driver; onClose: () => void }) {
  const [vehicleId, setVehicleId] = useState<string | null>(driver.currentVehicle?.id ?? null);
  const { message } = App.useApp();
  const qc = useQueryClient();
  const vehicles = useQuery({ queryKey: ['vehicles', 'options'], queryFn: () => vehiclesApi.list({ pageSize: 200, sortBy: 'vehicleCode', sortOrder: 'asc' }) });
  const m = useMutation({
    mutationFn: () => driversApi.assignVehicle(driver.id, vehicleId),
    onSuccess: () => {
      message.success('Đã cập nhật phân công');
      qc.invalidateQueries({ queryKey: ['drivers'] });
      qc.invalidateQueries({ queryKey: ['vehicles'] });
      onClose();
    },
    onError: (e) => message.error(getErrorMessage(e)),
  });
  return (
    <Modal open title={`Phân công phương tiện cho ${driver.fullName}`} okText="Lưu" cancelText="Hủy" onCancel={onClose} onOk={() => m.mutate()} confirmLoading={m.isPending} destroyOnHidden>
      <Select
        allowClear
        className="w-full"
        showSearch={{ optionFilterProp: 'label' }}
        value={vehicleId}
        onChange={(v) => setVehicleId(v ?? null)}
        placeholder="Chọn phương tiện (để trống để gỡ)"
        loading={vehicles.isLoading}
        options={vehicles.data?.items.map((v) => ({ value: v.id, label: `${v.licensePlate} (${v.vehicleCode})${v.currentDriver ? ' · ' + v.currentDriver.fullName : ''}` }))}
      />
    </Modal>
  );
}

function DriverDrawer({ id, onClose }: { id: string | null; onClose: () => void }) {
  const d = useQuery({ queryKey: ['drivers', 'detail', id], queryFn: () => driversApi.get(id!), enabled: !!id });
  const hist = useQuery({ queryKey: ['drivers', 'assignments', id], queryFn: () => driversApi.assignments(id!), enabled: !!id });
  const trips = useQuery({ queryKey: ['trips', 'by-driver', id], queryFn: () => tripsApi.list({ driverId: id!, pageSize: 10 }), enabled: !!id });
  const x = d.data;
  return (
    <Drawer open={!!id} onClose={onClose} size={600} title={x ? `${x.fullName} (${x.driverCode})` : 'Chi tiết tài xế'}>
      <QueryState loading={d.isLoading} error={d.error}>
        {x && (
          <Tabs
            items={[
              {
                key: 'info',
                label: 'Thông tin',
                children: (
                  <Descriptions bordered size="small" column={1} items={[
                    { label: 'Trạng thái', children: <DriverStatusTag status={x.status} /> },
                    { label: 'Điện thoại / Email', children: `${x.phone} · ${x.email ?? '—'}` },
                    { label: 'GPLX', children: `${x.licenseNumber} · hết hạn ${fmtDate(x.licenseExpiryDate)}` },
                    { label: 'Tài khoản', children: x.user ? `${x.user.username}${x.user.isActive ? '' : ' (đã khóa)'}` : 'Chưa có' },
                    { label: 'Xe hiện tại', children: x.currentVehicle?.licensePlate ?? '—' },
                    { label: 'Tổng số chuyến', children: fmtNumber(x.stats?.totalTrips) },
                    { label: 'Chuyến hoàn thành', children: fmtNumber(x.totalCompletedTrips) },
                    { label: 'Tổng quãng đường', children: fmtDistance(x.stats?.totalDistanceMeters) },
                    { label: 'Tổng doanh thu', children: fmtMoney(x.stats?.totalRevenue) },
                  ]} />
                ),
              },
              {
                key: 'assign',
                label: 'Lịch sử phân công xe',
                children: (
                  <Table rowKey="id" size="small" loading={hist.isLoading} dataSource={hist.data} pagination={false} columns={[
                    { title: 'Xe', render: (_, r) => r.vehicle?.licensePlate ?? '—' },
                    { title: 'Từ', dataIndex: 'assignedAt', render: (v) => fmtDateTime(v) },
                    { title: 'Đến', dataIndex: 'unassignedAt', render: (v) => (v ? fmtDateTime(v) : <b>Hiện tại</b>) },
                    { title: 'Ghi chú', dataIndex: 'note' },
                  ]} />
                ),
              },
              {
                key: 'trips',
                label: 'Chuyến gần đây',
                children: (
                  <Table rowKey="id" size="small" loading={trips.isLoading} dataSource={trips.data?.items} pagination={false} columns={[
                    { title: 'Mã', dataIndex: 'tripCode' },
                    { title: 'Trạng thái', dataIndex: 'status', render: (v) => <TripStatusTag status={v} /> },
                    { title: 'Thời gian', dataIndex: 'requestedAt', render: (v) => fmtDateTime(v) },
                    { title: 'Quãng đường', dataIndex: 'distanceMeters', render: (v) => fmtDistance(v) },
                  ]} />
                ),
              },
            ]}
          />
        )}
      </QueryState>
    </Drawer>
  );
}
