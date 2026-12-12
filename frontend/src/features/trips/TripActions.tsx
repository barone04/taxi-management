import { CarOutlined, CheckCircleOutlined, CloseCircleOutlined, PlayCircleOutlined } from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { App, Button, Form, Input, InputNumber, Modal, Popconfirm, Select, Space, Tooltip } from 'antd';
import { useState } from 'react';
import { getErrorMessage } from '../../api/client';
import { vehiclesApi } from '../../api/vehicles';
import { tripsApi } from '../../api/trips';
import { useAuth } from '../auth/AuthProvider';
import type { Trip } from '../../types';
import { VEHICLE_STATUS } from '../../utils/constants';
import { fmtMoney } from '../../utils/format';

/** Buttons for the allowed transitions of a trip, based on its status and the user's role. */
export function TripActions({ trip, size = 'small', onChanged }: { trip: Trip; size?: 'small' | 'middle'; onChanged?: (t: Trip) => void }) {
  const { user } = useAuth();
  const { message } = App.useApp();
  const qc = useQueryClient();
  const [assignOpen, setAssignOpen] = useState(false);
  const [completeOpen, setCompleteOpen] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const ops = user?.role === 'ADMIN' || user?.role === 'DISPATCHER';
  const own = user?.role === 'DRIVER' && user.driver?.id === trip.driver?.id;

  const done = (t: Trip, msg: string) => {
    message.success(msg);
    qc.invalidateQueries({ queryKey: ['trips'] });
    qc.invalidateQueries({ queryKey: ['trip', trip.id] });
    qc.invalidateQueries({ queryKey: ['tracking'] });
    onChanged?.(t);
  };
  const fail = (e: unknown) => message.error(getErrorMessage(e));

  const start = useMutation({ mutationFn: () => tripsApi.start(trip.id), onSuccess: (t) => done(t, `Đã bắt đầu chuyến ${t.tripCode}`), onError: fail });

  const canAssign = ops && ['PENDING', 'ASSIGNED'].includes(trip.status);
  const canStart = (ops || own) && trip.status === 'ASSIGNED';
  const canComplete = (ops || own) && trip.status === 'IN_PROGRESS';
  const canCancel = (ops && ['PENDING', 'ASSIGNED', 'IN_PROGRESS'].includes(trip.status)) || (own && trip.status === 'ASSIGNED');

  return (
    <Space size={4} wrap onClick={(e) => e.stopPropagation()}>
      {canAssign && (
        <Tooltip title={trip.status === 'ASSIGNED' ? 'Phân công lại' : 'Phân công xe & tài xế'}>
          <Button size={size} icon={<CarOutlined />} onClick={() => setAssignOpen(true)}>
            {size === 'middle' ? 'Phân công' : null}
          </Button>
        </Tooltip>
      )}
      {canStart && (
        <Popconfirm title="Bắt đầu chuyến xe?" okText="Bắt đầu" cancelText="Không" onConfirm={() => start.mutate()}>
          <Button size={size} type="primary" icon={<PlayCircleOutlined />} loading={start.isPending}>
            Bắt đầu
          </Button>
        </Popconfirm>
      )}
      {canComplete && (
        <Button size={size} type="primary" style={{ background: '#16a34a' }} icon={<CheckCircleOutlined />} onClick={() => setCompleteOpen(true)}>
          Kết thúc
        </Button>
      )}
      {canCancel && (
        <Button size={size} danger icon={<CloseCircleOutlined />} onClick={() => setCancelOpen(true)}>
          {size === 'middle' ? 'Hủy chuyến' : null}
        </Button>
      )}
      {assignOpen && <AssignModal trip={trip} onClose={() => setAssignOpen(false)} onDone={(t) => done(t, `Đã phân công chuyến ${t.tripCode}`)} />}
      {completeOpen && <CompleteModal trip={trip} onClose={() => setCompleteOpen(false)} onDone={(t) => done(t, `Hoàn thành chuyến ${t.tripCode} – ${fmtMoney(t.fareAmount)}`)} />}
      {cancelOpen && <CancelModal trip={trip} onClose={() => setCancelOpen(false)} onDone={(t) => done(t, `Đã hủy chuyến ${t.tripCode}`)} />}
    </Space>
  );
}

function AssignModal({ trip, onClose, onDone }: { trip: Trip; onClose: () => void; onDone: (t: Trip) => void }) {
  const [form] = Form.useForm<{ vehicleId: string }>();
  const { message } = App.useApp();
  const vehicles = useQuery({ queryKey: ['vehicles', 'assignable'], queryFn: () => vehiclesApi.list({ pageSize: 200, sortBy: 'vehicleCode', sortOrder: 'asc' }) });
  const m = useMutation({
    mutationFn: (v: { vehicleId: string }) => tripsApi.assign(trip.id, v),
    onSuccess: (t) => {
      onDone(t);
      onClose();
    },
    onError: (e) => message.error(getErrorMessage(e)),
  });
  const options = (vehicles.data?.items ?? []).map((v) => {
    const blocked = v.status !== 'AVAILABLE' || !v.currentDriver;
    return {
      value: v.id,
      disabled: blocked && v.id !== trip.vehicle?.id,
      label: `${v.licensePlate} · ${v.brand} ${v.model} · ${v.currentDriver ? v.currentDriver.fullName : 'chưa có tài xế'} · ${VEHICLE_STATUS[v.status].label}`,
    };
  });
  return (
    <Modal open title={`Phân công chuyến ${trip.tripCode}`} okText="Phân công" cancelText="Đóng" onCancel={onClose} onOk={() => form.submit()} confirmLoading={m.isPending} destroyOnHidden>
      <p className="mb-3 text-slate-500">
        Chọn phương tiện đang sẵn sàng; tài xế hiện tại của xe sẽ được phân công. Hệ thống kiểm tra xung đột (xe/tài xế đang có chuyến khác, xe bảo trì).
      </p>
      <Form form={form} layout="vertical" onFinish={(v) => m.mutate(v)} initialValues={{ vehicleId: trip.vehicle?.id }}>
        <Form.Item name="vehicleId" label="Phương tiện" rules={[{ required: true, message: 'Chọn phương tiện' }]}>
          <Select showSearch={{ optionFilterProp: 'label' }} loading={vehicles.isLoading} options={options} placeholder="Tìm theo biển số, tài xế..." />
        </Form.Item>
      </Form>
    </Modal>
  );
}

function CompleteModal({ trip, onClose, onDone }: { trip: Trip; onClose: () => void; onDone: (t: Trip) => void }) {
  const [form] = Form.useForm<{ fareAmount?: number; notes?: string }>();
  const { message } = App.useApp();
  const m = useMutation({
    mutationFn: (v: { fareAmount?: number; notes?: string }) => tripsApi.complete(trip.id, { fareAmount: v.fareAmount ?? undefined, notes: v.notes || undefined }),
    onSuccess: (t) => {
      onDone(t);
      onClose();
    },
    onError: (e) => message.error(getErrorMessage(e)),
  });
  return (
    <Modal open title={`Kết thúc chuyến ${trip.tripCode}`} okText="Kết thúc chuyến" cancelText="Đóng" onCancel={onClose} onOk={() => form.submit()} confirmLoading={m.isPending} destroyOnHidden>
      <p className="mb-3 text-slate-500">Quãng đường và thời gian được hệ thống tự tính từ dữ liệu GPS. Để trống cước phí để tính theo bảng giá.</p>
      <Form form={form} layout="vertical" onFinish={(v) => m.mutate(v)}>
        <Form.Item name="fareAmount" label="Cước phí (VND) – tùy chọn">
          <InputNumber min={0} step={1000} style={{ width: '100%' }} formatter={(v) => `${v ?? ''}`.replace(/\B(?=(\d{3})+(?!\d))/g, '.')} />
        </Form.Item>
        <Form.Item name="notes" label="Ghi chú">
          <Input.TextArea rows={2} maxLength={2000} />
        </Form.Item>
      </Form>
    </Modal>
  );
}

function CancelModal({ trip, onClose, onDone }: { trip: Trip; onClose: () => void; onDone: (t: Trip) => void }) {
  const [form] = Form.useForm<{ reason: string }>();
  const { message } = App.useApp();
  const m = useMutation({
    mutationFn: (v: { reason: string }) => tripsApi.cancel(trip.id, v.reason),
    onSuccess: (t) => {
      onDone(t);
      onClose();
    },
    onError: (e) => message.error(getErrorMessage(e)),
  });
  return (
    <Modal open title={`Hủy chuyến ${trip.tripCode}`} okText="Xác nhận hủy" okButtonProps={{ danger: true }} cancelText="Đóng" onCancel={onClose} onOk={() => form.submit()} confirmLoading={m.isPending} destroyOnHidden>
      <Form form={form} layout="vertical" onFinish={(v) => m.mutate(v)}>
        <Form.Item name="reason" label="Lý do hủy" rules={[{ required: true, message: 'Vui lòng nhập lý do hủy' }, { min: 3, message: 'Tối thiểu 3 ký tự' }]}>
          <Input.TextArea rows={3} maxLength={255} showCount />
        </Form.Item>
      </Form>
    </Modal>
  );
}
