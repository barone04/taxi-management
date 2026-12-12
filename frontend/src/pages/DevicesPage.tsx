import { CopyOutlined, EditOutlined, KeyOutlined, PlusOutlined, SearchOutlined, StopOutlined } from '@ant-design/icons';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, App, Button, Card, Form, Input, Modal, Popconfirm, Select, Space, Table, Tag, Tooltip, Typography } from 'antd';
import { useState } from 'react';
import { getErrorMessage } from '../api/client';
import { devicesApi } from '../api/gps';
import { vehiclesApi } from '../api/vehicles';
import { PageHeader } from '../components/PageHeader';
import { QueryState } from '../components/QueryState';
import { useDebounce } from '../hooks/useDebounce';
import { useTableQuery } from '../hooks/useTableQuery';
import type { GpsDevice } from '../types';
import { fmtDateTime, fromNow } from '../utils/format';

export default function DevicesPage() {
  const { message } = App.useApp();
  const qc = useQueryClient();
  const tq = useTableQuery('deviceCode', 'asc');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<string>();
  const [editing, setEditing] = useState<GpsDevice | 'new' | null>(null);
  const [issuedKey, setIssuedKey] = useState<GpsDevice | null>(null);
  const s = useDebounce(search.trim());
  const params = { ...tq.state, search: s || undefined, status };
  const q = useQuery({ queryKey: ['devices', 'list', params], queryFn: () => devicesApi.list(params), placeholderData: keepPreviousData });
  const done = (msg: string) => {
    message.success(msg);
    qc.invalidateQueries({ queryKey: ['devices'] });
    qc.invalidateQueries({ queryKey: ['vehicles'] });
  };
  const rotate = useMutation({ mutationFn: devicesApi.rotateKey, onSuccess: (d) => { done('Đã cấp API key mới'); setIssuedKey(d); }, onError: (e) => message.error(getErrorMessage(e)) });
  const revoke = useMutation({ mutationFn: devicesApi.revoke, onSuccess: () => done('Đã thu hồi thiết bị'), onError: (e) => message.error(getErrorMessage(e)) });

  return (
    <div>
      <PageHeader title="Quản lý thiết bị GPS" subtitle="Thiết bị gửi dữ liệu định vị qua API key riêng (header X-API-Key)" extra={<Button type="primary" icon={<PlusOutlined />} onClick={() => setEditing('new')}>Đăng ký thiết bị</Button>} />
      <Card size="small">
        <div className="mb-3 flex flex-wrap gap-2">
          <Input allowClear prefix={<SearchOutlined />} placeholder="Mã thiết bị, IMEI, biển số..." style={{ width: 300 }} value={search} onChange={(e) => { setSearch(e.target.value); tq.resetPage(); }} />
          <Select allowClear placeholder="Trạng thái" style={{ width: 160 }} value={status} onChange={(v) => { setStatus(v); tq.resetPage(); }} options={[{ value: 'ACTIVE', label: 'Hoạt động' }, { value: 'INACTIVE', label: 'Đã thu hồi' }]} />
        </div>
        {q.error ? <QueryState error={q.error} onRetry={() => q.refetch()}>{null}</QueryState> : (
          <Table<GpsDevice>
            rowKey="id"
            loading={q.isFetching}
            dataSource={q.data?.items}
            onChange={tq.onChange as never}
            pagination={tq.pagination(q.data?.meta.total)}
            scroll={{ x: 900 }}
            columns={[
              { title: 'Mã thiết bị', dataIndex: 'deviceCode', key: 'deviceCode', sorter: true, sortOrder: tq.sortOrderOf('deviceCode'), render: (v) => <b>{v}</b> },
              { title: 'IMEI', dataIndex: 'imei', key: 'imei', sorter: true, sortOrder: tq.sortOrderOf('imei') },
              { title: 'Gắn trên xe', key: 'vehicle', render: (_, r) => r.vehicle ? `${r.vehicle.licensePlate} (${r.vehicle.vehicleCode})` : <span className="text-slate-400">Chưa gắn</span> },
              { title: 'API key', dataIndex: 'apiKeyPrefix', render: (v) => (v ? <Typography.Text code>{v}…</Typography.Text> : '—') },
              { title: 'Tín hiệu gần nhất', dataIndex: 'lastSeenAt', key: 'lastSeenAt', sorter: true, sortOrder: tq.sortOrderOf('lastSeenAt'), render: (v) => (v ? <Tooltip title={fmtDateTime(v, true)}>{fromNow(v)}</Tooltip> : '—') },
              { title: 'Trạng thái', dataIndex: 'status', key: 'status', sorter: true, sortOrder: tq.sortOrderOf('status'), render: (v) => (v === 'ACTIVE' ? <Tag color="success">Hoạt động</Tag> : <Tag>Đã thu hồi</Tag>) },
              {
                title: 'Thao tác',
                key: 'a',
                width: 140,
                render: (_, r) => (
                  <Space size={4}>
                    <Tooltip title="Sửa / gắn xe"><Button size="small" icon={<EditOutlined />} onClick={() => setEditing(r)} /></Tooltip>
                    <Popconfirm title="Cấp lại API key?" description="Key cũ sẽ mất hiệu lực ngay lập tức." okText="Cấp lại" cancelText="Không" onConfirm={() => rotate.mutate(r.id)}>
                      <Tooltip title="Cấp lại API key"><Button size="small" icon={<KeyOutlined />} /></Tooltip>
                    </Popconfirm>
                    {r.status === 'ACTIVE' && (
                      <Popconfirm title="Thu hồi thiết bị?" description="API key bị vô hiệu hóa; dữ liệu GPS lịch sử được giữ lại." okText="Thu hồi" okButtonProps={{ danger: true }} cancelText="Không" onConfirm={() => revoke.mutate(r.id)}>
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
      {editing && <DeviceForm device={editing === 'new' ? null : editing} onClose={(d) => { setEditing(null); if (d?.apiKey) setIssuedKey(d); }} />}
      {issuedKey && <ApiKeyModal device={issuedKey} onClose={() => setIssuedKey(null)} />}
    </div>
  );
}

function DeviceForm({ device, onClose }: { device: GpsDevice | null; onClose: (d?: GpsDevice) => void }) {
  const [form] = Form.useForm<{ deviceCode: string; imei: string; vehicleId?: string | null; status: string }>();
  const { message } = App.useApp();
  const qc = useQueryClient();
  const vehicles = useQuery({ queryKey: ['vehicles', 'options'], queryFn: () => vehiclesApi.list({ pageSize: 200, sortBy: 'vehicleCode', sortOrder: 'asc' }) });
  const m = useMutation({
    mutationFn: (v: { deviceCode: string; imei: string; vehicleId?: string | null; status: string }) =>
      device ? devicesApi.update(device.id, { imei: v.imei, vehicleId: v.vehicleId ?? null, status: v.status }) : devicesApi.create({ ...v, vehicleId: v.vehicleId ?? undefined }),
    onSuccess: (d) => {
      message.success(device ? 'Đã cập nhật thiết bị' : 'Đã đăng ký thiết bị');
      qc.invalidateQueries({ queryKey: ['devices'] });
      qc.invalidateQueries({ queryKey: ['vehicles'] });
      onClose(d);
    },
    onError: (e) => message.error(getErrorMessage(e)),
  });
  return (
    <Modal open title={device ? `Sửa thiết bị ${device.deviceCode}` : 'Đăng ký thiết bị GPS'} okText="Lưu" cancelText="Hủy" onCancel={() => onClose()} onOk={() => form.submit()} confirmLoading={m.isPending} destroyOnHidden>
      <Form form={form} layout="vertical" onFinish={(v) => m.mutate(v)} initialValues={device ? { ...device, vehicleId: device.vehicle?.id } : { status: 'ACTIVE' }}>
        <Form.Item name="deviceCode" label="Mã thiết bị" rules={[{ required: true }, { pattern: /^[A-Za-z0-9-]{3,30}$/, message: '3-30 ký tự' }]}><Input disabled={!!device} placeholder="GPS-0021" /></Form.Item>
        <Form.Item name="imei" label="IMEI" rules={[{ required: true }, { pattern: /^[0-9]{14,17}$/, message: '14-17 chữ số' }]}><Input /></Form.Item>
        <Form.Item name="vehicleId" label="Gắn vào phương tiện">
          <Select allowClear showSearch={{ optionFilterProp: 'label' }} loading={vehicles.isLoading} options={vehicles.data?.items.filter((v) => !v.gpsDevice || v.gpsDevice.id === device?.id).map((v) => ({ value: v.id, label: `${v.licensePlate} (${v.vehicleCode})` }))} />
        </Form.Item>
        <Form.Item name="status" label="Trạng thái"><Select options={[{ value: 'ACTIVE', label: 'Hoạt động' }, { value: 'INACTIVE', label: 'Tạm ngưng' }]} /></Form.Item>
      </Form>
    </Modal>
  );
}

function ApiKeyModal({ device, onClose }: { device: GpsDevice; onClose: () => void }) {
  const { message } = App.useApp();
  return (
    <Modal open title={`API key của thiết bị ${device.deviceCode}`} onCancel={onClose} footer={<Button type="primary" onClick={onClose}>Tôi đã lưu key</Button>} maskClosable={false}>
      <Alert type="warning" showIcon className="mb-3" title="Key chỉ hiển thị MỘT lần. Hệ thống chỉ lưu bản băm SHA-256, không thể xem lại." />
      <Input.Group compact>
        <Input readOnly value={device.apiKey} style={{ width: 'calc(100% - 40px)', fontFamily: 'monospace' }} />
        <Button icon={<CopyOutlined />} onClick={() => { void navigator.clipboard?.writeText(device.apiKey ?? ''); message.success('Đã sao chép'); }} />
      </Input.Group>
      <Typography.Paragraph type="secondary" className="mt-3 text-xs">
        Thiết bị gửi: <Typography.Text code>POST /api/gps/positions</Typography.Text> với header <Typography.Text code>X-API-Key</Typography.Text>.
      </Typography.Paragraph>
    </Modal>
  );
}
