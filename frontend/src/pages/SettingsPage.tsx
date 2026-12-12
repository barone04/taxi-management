import { SaveOutlined } from '@ant-design/icons';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { App, Button, Card, Col, Form, Input, InputNumber, Row, Table, Tabs, Tooltip, Typography } from 'antd';
import { useState } from 'react';
import { auditApi, settingsApi } from '../api/admin';
import { authApi } from '../api/auth';
import { getErrorMessage } from '../api/client';
import { PageHeader } from '../components/PageHeader';
import { QueryState } from '../components/QueryState';
import { useAuth } from '../features/auth/AuthProvider';
import type { AuditLog } from '../types';
import { fmtDateTime } from '../utils/format';

const GROUPS: Array<{ prefix: string; title: string }> = [
  { prefix: 'journey.', title: 'Xử lý hành trình' },
  { prefix: 'tracking.', title: 'Giám sát trực tuyến' },
  { prefix: 'gps.', title: 'Dữ liệu GPS' },
  { prefix: 'fare.', title: 'Bảng giá cước' },
];

export default function SettingsPage() {
  const { hasRole } = useAuth();
  const items = [
    ...(hasRole('ADMIN', 'DISPATCHER') ? [{ key: 'system', label: 'Cấu hình hệ thống', children: <SystemSettings editable={hasRole('ADMIN')} /> }] : []),
    { key: 'account', label: 'Đổi mật khẩu', children: <ChangePassword /> },
    ...(hasRole('ADMIN') ? [{ key: 'audit', label: 'Nhật ký thao tác', children: <AuditLogs /> }] : []),
  ];
  return (
    <div>
      <PageHeader title="Cài đặt hệ thống" />
      <Tabs items={items} />
    </div>
  );
}

function SystemSettings({ editable }: { editable: boolean }) {
  const { message } = App.useApp();
  const qc = useQueryClient();
  const [form] = Form.useForm<Record<string, number>>();
  const q = useQuery({ queryKey: ['settings'], queryFn: settingsApi.list });
  const m = useMutation({
    mutationFn: (v: Record<string, number>) => {
      const changed = Object.fromEntries(Object.entries(v).filter(([k, val]) => q.data?.find((s) => s.key === k)?.value !== val));
      return settingsApi.update(changed);
    },
    onSuccess: () => { message.success('Đã lưu cấu hình'); qc.invalidateQueries({ queryKey: ['settings'] }); qc.invalidateQueries({ queryKey: ['tracking'] }); },
    onError: (e) => message.error(getErrorMessage(e)),
  });
  return (
    <QueryState loading={q.isLoading} error={q.error} onRetry={() => q.refetch()}>
      {q.data && (
        <Form form={form} layout="vertical" disabled={!editable} initialValues={Object.fromEntries(q.data.map((s) => [s.key, s.value]))} onFinish={(v) => m.mutate(v)}>
          <Row gutter={[12, 12]}>
            {GROUPS.map((g) => (
              <Col xs={24} lg={12} key={g.prefix}>
                <Card size="small" title={g.title} className="h-full">
                  {q.data.filter((s) => s.key.startsWith(g.prefix)).map((s) => (
                    <Form.Item key={s.key} name={s.key} label={s.description ?? s.key} rules={[{ required: true }, { type: 'number', min: s.min, max: s.max }]} extra={<span className="text-xs">{s.key} · mặc định {s.defaultValue} · [{s.min} – {s.max}]</span>}>
                      <InputNumber min={s.min} max={s.max} style={{ width: '100%' }} />
                    </Form.Item>
                  ))}
                </Card>
              </Col>
            ))}
          </Row>
          {editable && (
            <Button type="primary" htmlType="submit" icon={<SaveOutlined />} className="mt-3" loading={m.isPending}>
              Lưu cấu hình
            </Button>
          )}
        </Form>
      )}
    </QueryState>
  );
}

function ChangePassword() {
  const { message } = App.useApp();
  const [form] = Form.useForm<{ currentPassword: string; newPassword: string; confirm: string }>();
  const m = useMutation({
    mutationFn: (v: { currentPassword: string; newPassword: string }) => authApi.changePassword(v.currentPassword, v.newPassword),
    onSuccess: () => { message.success('Đã đổi mật khẩu. Các phiên đăng nhập khác đã bị thu hồi.'); form.resetFields(); },
    onError: (e) => message.error(getErrorMessage(e)),
  });
  return (
    <Card size="small" style={{ maxWidth: 480 }}>
      <Form form={form} layout="vertical" onFinish={(v) => m.mutate(v)}>
        <Form.Item name="currentPassword" label="Mật khẩu hiện tại" rules={[{ required: true }]}><Input.Password autoComplete="current-password" /></Form.Item>
        <Form.Item name="newPassword" label="Mật khẩu mới" rules={[{ required: true }, { min: 8, message: 'Tối thiểu 8 ký tự' }, { pattern: /(?=.*[A-Za-z])(?=.*\d)/, message: 'Gồm chữ và số' }]}><Input.Password autoComplete="new-password" /></Form.Item>
        <Form.Item name="confirm" label="Nhập lại mật khẩu mới" dependencies={['newPassword']} rules={[{ required: true }, ({ getFieldValue }) => ({ validator: (_, v) => (v === getFieldValue('newPassword') ? Promise.resolve() : Promise.reject(new Error('Mật khẩu nhập lại không khớp'))) })]}><Input.Password autoComplete="new-password" /></Form.Item>
        <Button type="primary" htmlType="submit" loading={m.isPending}>Đổi mật khẩu</Button>
      </Form>
    </Card>
  );
}

function AuditLogs() {
  const [page, setPage] = useState({ page: 1, pageSize: 20 });
  const [search, setSearch] = useState('');
  const q = useQuery({ queryKey: ['audit', page, search], queryFn: () => auditApi.list({ ...page, search: search || undefined }), placeholderData: keepPreviousData });
  return (
    <Card size="small">
      <Input.Search allowClear placeholder="Tìm theo hành động / đối tượng" style={{ width: 300 }} className="mb-3" onSearch={(v) => { setSearch(v.trim()); setPage((p) => ({ ...p, page: 1 })); }} />
      <Table<AuditLog>
        rowKey="id"
        size="small"
        loading={q.isFetching}
        dataSource={q.data?.items}
        scroll={{ x: 900 }}
        pagination={{ current: page.page, pageSize: page.pageSize, total: q.data?.meta.total, onChange: (p, s) => setPage({ page: p, pageSize: s }) }}
        columns={[
          { title: 'Thời gian', dataIndex: 'createdAt', width: 170, render: (v) => fmtDateTime(v, true) },
          { title: 'Người thực hiện', key: 'u', render: (_, r) => r.user?.username ?? '—' },
          { title: 'Hành động', dataIndex: 'action', render: (v) => <Typography.Text code>{v}</Typography.Text> },
          { title: 'Đối tượng', key: 'e', render: (_, r) => `${r.entityType}${r.entityId ? ' · ' + r.entityId.slice(0, 8) : ''}` },
          { title: 'IP', dataIndex: 'ipAddress', width: 130 },
          { title: 'Chi tiết', key: 'd', render: (_, r) => (r.newValue || r.oldValue ? <Tooltip title={<pre className="max-h-80 overflow-auto text-xs">{JSON.stringify({ old: r.oldValue, new: r.newValue }, null, 2)}</pre>}><a>Xem</a></Tooltip> : '—') },
        ]}
      />
    </Card>
  );
}
