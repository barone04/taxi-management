import { useMutation, useQueryClient } from '@tanstack/react-query';
import { App, Col, Form, Input, InputNumber, Modal, Row } from 'antd';
import { getErrorMessage } from '../../api/client';
import { tripsApi, type TripInput } from '../../api/trips';
import type { LatLng, Trip } from '../../types';
import { LocationPicker } from './LocationPicker';

interface FormValues {
  customerName?: string;
  customerPhone?: string;
  pickupAddress: string;
  dropoffAddress: string;
  pickupLat?: number;
  pickupLng?: number;
  dropoffLat?: number;
  dropoffLng?: number;
  notes?: string;
}

const toPoint = (lat?: number | null, lng?: number | null): LatLng | null =>
  lat !== undefined && lat !== null && lng !== undefined && lng !== null ? { lat, lng } : null;

export function TripFormModal({ trip, open, onClose }: { trip?: Trip | null; open: boolean; onClose: (t?: Trip) => void }) {
  const [form] = Form.useForm<FormValues>();
  const { message } = App.useApp();
  const qc = useQueryClient();
  const values = Form.useWatch([], form) as FormValues | undefined;

  const m = useMutation({
    mutationFn: (v: FormValues) => {
      const body: TripInput = {
        customerName: v.customerName?.trim() || (trip ? null : undefined),
        customerPhone: v.customerPhone?.trim() || (trip ? null : undefined),
        pickupAddress: v.pickupAddress.trim(),
        dropoffAddress: v.dropoffAddress.trim(),
        pickupLocation: toPoint(v.pickupLat, v.pickupLng) ?? (trip ? null : undefined),
        dropoffLocation: toPoint(v.dropoffLat, v.dropoffLng) ?? (trip ? null : undefined),
        notes: v.notes?.trim() || (trip ? null : undefined),
      };
      return trip ? tripsApi.update(trip.id, body) : tripsApi.create(body);
    },
    onSuccess: (t) => {
      message.success(trip ? 'Đã cập nhật chuyến xe' : `Đã tạo chuyến ${t.tripCode}`);
      qc.invalidateQueries({ queryKey: ['trips'] });
      qc.invalidateQueries({ queryKey: ['trip', t.id] });
      onClose(t);
    },
    onError: (e) => message.error(getErrorMessage(e)),
  });

  return (
    <Modal
      open={open}
      title={trip ? `Sửa chuyến ${trip.tripCode}` : 'Tạo chuyến xe mới'}
      okText={trip ? 'Lưu' : 'Tạo chuyến'}
      cancelText="Hủy"
      width={760}
      onCancel={() => onClose()}
      onOk={() => form.submit()}
      confirmLoading={m.isPending}
      destroyOnHidden
    >
      <Form
        form={form}
        layout="vertical"
        onFinish={(v) => m.mutate(v)}
        initialValues={
          trip
            ? {
                customerName: trip.customerName ?? undefined,
                customerPhone: trip.customerPhone ?? undefined,
                pickupAddress: trip.pickupAddress,
                dropoffAddress: trip.dropoffAddress,
                pickupLat: trip.pickupLocation?.lat,
                pickupLng: trip.pickupLocation?.lng,
                dropoffLat: trip.dropoffLocation?.lat,
                dropoffLng: trip.dropoffLocation?.lng,
                notes: trip.notes ?? undefined,
              }
            : undefined
        }
      >
        <Row gutter={12}>
          <Col xs={24} md={12}>
            <Form.Item name="customerName" label="Tên khách hàng" rules={[{ max: 120 }]}>
              <Input placeholder="Không bắt buộc" />
            </Form.Item>
          </Col>
          <Col xs={24} md={12}>
            <Form.Item name="customerPhone" label="Số điện thoại khách" rules={[{ pattern: /^\+?[0-9]{9,15}$/, message: 'Số điện thoại không hợp lệ' }]}>
              <Input placeholder="VD: 0901234567" />
            </Form.Item>
          </Col>
          <Col xs={24} md={12}>
            <Form.Item name="pickupAddress" label="Địa chỉ đón" rules={[{ required: true, message: 'Nhập địa chỉ đón' }, { min: 3, max: 255 }]}>
              <Input />
            </Form.Item>
          </Col>
          <Col xs={24} md={12}>
            <Form.Item name="dropoffAddress" label="Địa chỉ trả" rules={[{ required: true, message: 'Nhập địa chỉ trả' }, { min: 3, max: 255 }]}>
              <Input />
            </Form.Item>
          </Col>
          {(['pickup', 'dropoff'] as const).map((k) => (
            <Col xs={24} md={12} key={k}>
              <div className="flex gap-2">
                <Form.Item name={`${k}Lat`} label={k === 'pickup' ? 'Vĩ độ điểm đón' : 'Vĩ độ điểm trả'} className="flex-1">
                  <InputNumber min={-90} max={90} step={0.0001} style={{ width: '100%' }} />
                </Form.Item>
                <Form.Item name={`${k}Lng`} label="Kinh độ" className="flex-1">
                  <InputNumber min={-180} max={180} step={0.0001} style={{ width: '100%' }} />
                </Form.Item>
              </div>
            </Col>
          ))}
        </Row>
        <LocationPicker
          pickup={toPoint(values?.pickupLat, values?.pickupLng)}
          dropoff={toPoint(values?.dropoffLat, values?.dropoffLng)}
          onChange={(which, p) => form.setFieldsValue({ [`${which}Lat`]: p.lat, [`${which}Lng`]: p.lng })}
        />
        <Form.Item name="notes" label="Ghi chú" className="mt-3" rules={[{ max: 2000 }]}>
          <Input.TextArea rows={2} />
        </Form.Item>
      </Form>
    </Modal>
  );
}
