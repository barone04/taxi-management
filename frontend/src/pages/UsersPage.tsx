import { EditOutlined, LockOutlined, PlusOutlined, SearchOutlined } from '@ant-design/icons';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { App, Button, Card, Form, Input, Modal, Popconfirm, Select, Space, Switch, Table, Tag, Tooltip } from 'antd';
import { useState } from 'react';
import { usersApi, type UserInput } from '../api/admin';
import { getErrorMessage } from '../api/client';
import { driversApi } from '../api/drivers';
import { PageHeader } from '../components/PageHeader';
import { QueryState } from '../components/QueryState';
import { useAuth } from '../features/auth/AuthProvider';
import { useDebounce } from '../hooks/useDebounce';
import { useTableQuery } from '../hooks/useTableQuery';
import type { Role, UserAccount } from '../types';
import { ROLE_LABEL } from '../utils/constants';
import { fmtDateTime } from '../utils/format';

export default function UsersPage() {
  const { user: me } = useAuth();
  const { message } = App.useApp();
  const qc = useQueryClient();
  const tq = useTableQuery('createdAt');
  const [search, setSearch] = useState('');
  const [role, setRole] = useState<Role>();
  const [editing, setEditing] = useState<UserAccount | 'new' | null>(null);
  const s = useDebounce(search.trim());
  const params = { ...tq.state, search: s || undefined, role };
  const q = useQuery({ queryKey: ['users', params], queryFn: () => usersApi.list(params), placeholderData: keepPreviousData });
  const lock = useMutation({
    mutationFn: usersApi.deactivate,
    onSuccess: () => { message.success('Đã khóa tài khoản'); qc.invalidateQueries({ queryKey: ['users'] }); },
    onError: (e) => message.error(getErrorMessage(e)),
  });
  return (
    <div>
      <PageHeader title="Quản lý người dùng" subtitle="Tài khoản và phân quyền (RBAC)" extra={<Button type="primary" icon={<PlusOutlined />} onClick={() => setEditing('new')}>Thêm tài khoản</Button>} />
      <Card size="small">
        <div className="mb-3 flex flex-wrap gap-2">
          <Input allowClear prefix={<SearchOutlined />} placeholder="Tên đăng nhập, email, họ tên..." style={{ width: 300 }} value={search} onChange={(e) => { setSearch(e.target.value); tq.resetPage(); }} />
          <Select allowClear placeholder="Vai trò" style={{ width: 180 }} value={role} onChange={(v) => { setRole(v); tq.resetPage(); }} options={Object.entries(ROLE_LABEL).map(([k, v]) => ({ value: k, label: v }))} />
        </div>
        {q.error ? <QueryState error={q.error} onRetry={() => q.refetch()}>{null}</QueryState> : (
          <Table<UserAccount>
            rowKey="id"
            loading={q.isFetching}
            dataSource={q.data?.items}
            onChange={tq.onChange as never}
            pagination={tq.pagination(q.data?.meta.total)}
            scroll={{ x: 900 }}
            columns={[
              { title: 'Tên đăng nhập', dataIndex: 'username', key: 'username', sorter: true, sortOrder: tq.sortOrderOf('username'), render: (v) => <b>{v}</b> },
              { title: 'Họ tên', dataIndex: 'fullName', key: 'fullName', sorter: true, sortOrder: tq.sortOrderOf('fullName') },
              { title: 'Email', dataIndex: 'email' },
              { title: 'Vai trò', key: 'role', render: (_, r) => <Tag color={r.role.name === 'ADMIN' ? 'red' : r.role.name === 'DISPATCHER' ? 'blue' : 'green'}>{ROLE_LABEL[r.role.name]}</Tag> },
              { title: 'Hồ sơ tài xế', key: 'driver', render: (_, r) => r.driver ? `${r.driver.driverCode}` : '—' },
              { title: 'Đăng nhập gần nhất', dataIndex: 'lastLoginAt', key: 'lastLoginAt', sorter: true, sortOrder: tq.sortOrderOf('lastLoginAt'), render: (v) => fmtDateTime(v) },
              { title: 'Trạng thái', dataIndex: 'isActive', render: (v) => (v ? <Tag color="success">Hoạt động</Tag> : <Tag>Đã khóa</Tag>) },
              {
                title: 'Thao tác', key: 'a', width: 110,
                render: (_, r) => (
                  <Space size={4}>
                    <Tooltip title="Sửa / phân quyền"><Button size="small" icon={<EditOutlined />} onClick={() => setEditing(r)} /></Tooltip>
                    {r.isActive && r.id !== me?.id && (
                      <Popconfirm title="Khóa tài khoản này?" okText="Khóa" okButtonProps={{ danger: true }} cancelText="Không" onConfirm={() => lock.mutate(r.id)}>
                        <Button size="small" danger icon={<LockOutlined />} />
                      </Popconfirm>
                    )}
                  </Space>
                ),
              },
            ]}
          />
        )}
      </Card>
      {editing && <UserForm user={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

function UserForm({ user, onClose }: { user: UserAccount | null; onClose: () => void }) {
  const [form] = Form.useForm<UserInput>();
  const role = Form.useWatch('role', form);
  const { message } = App.useApp();
  const qc = useQueryClient();
  const drivers = useQuery({ queryKey: ['drivers', 'options-all'], queryFn: () => driversApi.list({ pageSize: 200, sortBy: 'driverCode', sortOrder: 'asc' }), enabled: role === 'DRIVER' });
  const m = useMutation({
    mutationFn: (v: UserInput) => {
      const body = { ...v, password: v.password || undefined, driverId: v.driverId ?? (user ? null : undefined) };
      if (user) {
        const { username: _u, ...rest } = body;
        void _u;
        return usersApi.update(user.id, rest);
      }
      return usersApi.create(body);
    },
    onSuccess: () => { message.success(user ? 'Đã cập nhật tài khoản' : 'Đã tạo tài khoản'); qc.invalidateQueries({ queryKey: ['users'] }); onClose(); },
    onError: (e) => message.error(getErrorMessage(e)),
  });
  return (
    <Modal open title={user ? `Sửa tài khoản ${user.username}` : 'Thêm tài khoản'} okText="Lưu" cancelText="Hủy" onCancel={onClose} onOk={() => form.submit()} confirmLoading={m.isPending} destroyOnHidden>
      <Form form={form} layout="vertical" onFinish={(v) => m.mutate(v)} initialValues={user ? { email: user.email, fullName: user.fullName, role: user.role.name, isActive: user.isActive, driverId: user.driver?.id, username: user.username } : { role: 'DISPATCHER', isActive: true }}>
        <Form.Item name="username" label="Tên đăng nhập" rules={[{ required: !user }, { pattern: /^[a-zA-Z0-9_.-]{3,50}$/, message: '3-50 ký tự: chữ, số, _ . -' }]}><Input disabled={!!user} autoComplete="off" /></Form.Item>
        <Form.Item name="fullName" label="Họ tên" rules={[{ required: true }, { min: 2, max: 120 }]}><Input /></Form.Item>
        <Form.Item name="email" label="Email" rules={[{ required: true }, { type: 'email', message: 'Email không hợp lệ' }]}><Input /></Form.Item>
        <Form.Item name="password" label={user ? 'Đặt lại mật khẩu (để trống nếu giữ nguyên)' : 'Mật khẩu'} rules={[{ required: !user }, { min: 8, message: 'Tối thiểu 8 ký tự' }, { pattern: /(?=.*[A-Za-z])(?=.*\d)/, message: 'Gồm chữ và số' }]}><Input.Password autoComplete="new-password" /></Form.Item>
        <Form.Item name="role" label="Vai trò" rules={[{ required: true }]}><Select options={Object.entries(ROLE_LABEL).map(([k, v]) => ({ value: k, label: v }))} /></Form.Item>
        {role === 'DRIVER' && (
          <Form.Item name="driverId" label="Liên kết hồ sơ tài xế">
            <Select allowClear showSearch={{ optionFilterProp: 'label' }} loading={drivers.isLoading} options={drivers.data?.items.filter((d) => !d.userId || d.userId === user?.id).map((d) => ({ value: d.id, label: `${d.fullName} (${d.driverCode})` }))} />
          </Form.Item>
        )}
        <Form.Item name="isActive" label="Hoạt động" valuePropName="checked"><Switch /></Form.Item>
      </Form>
    </Modal>
  );
}
