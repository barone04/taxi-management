import type { DriverStatus, Role, SignalStatus, TripStatus, VehicleStatus } from '../types';

/** UI labels / colours for enum values (presentation only, no business data). */
export const TRIP_STATUS: Record<TripStatus, { label: string; color: string }> = {
  PENDING: { label: 'Chờ phân công', color: 'default' },
  ASSIGNED: { label: 'Đã phân công', color: 'gold' },
  IN_PROGRESS: { label: 'Đang thực hiện', color: 'processing' },
  COMPLETED: { label: 'Hoàn thành', color: 'success' },
  CANCELLED: { label: 'Đã hủy', color: 'error' },
};

export const VEHICLE_STATUS: Record<VehicleStatus, { label: string; color: string; hex: string }> = {
  AVAILABLE: { label: 'Sẵn sàng', color: 'success', hex: '#16a34a' },
  ON_TRIP: { label: 'Đang chạy chuyến', color: 'processing', hex: '#2563eb' },
  MAINTENANCE: { label: 'Bảo trì', color: 'warning', hex: '#ea580c' },
  OFFLINE: { label: 'Không hoạt động', color: 'default', hex: '#64748b' },
};

export const DRIVER_STATUS: Record<DriverStatus, { label: string; color: string }> = {
  ACTIVE: { label: 'Đang hoạt động', color: 'success' },
  ON_LEAVE: { label: 'Nghỉ phép', color: 'warning' },
  INACTIVE: { label: 'Ngừng hoạt động', color: 'default' },
};

export const SIGNAL_STATUS: Record<SignalStatus, { label: string; color: string }> = {
  ONLINE: { label: 'Có tín hiệu', color: 'success' },
  LOST: { label: 'Mất tín hiệu', color: 'error' },
  NO_DATA: { label: 'Chưa có dữ liệu', color: 'default' },
};

export const ROLE_LABEL: Record<Role, string> = {
  ADMIN: 'Quản trị viên',
  DISPATCHER: 'Điều hành viên',
  DRIVER: 'Tài xế',
};

export const DEFAULT_CENTER: [number, number] = [10.7769, 106.7009]; // TP. Hồ Chí Minh
