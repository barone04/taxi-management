import { Tag } from 'antd';
import type { DriverStatus, SignalStatus, TripStatus, VehicleStatus } from '../types';
import { DRIVER_STATUS, SIGNAL_STATUS, TRIP_STATUS, VEHICLE_STATUS } from '../utils/constants';

export const TripStatusTag = ({ status }: { status: TripStatus }) => (
  <Tag color={TRIP_STATUS[status]?.color}>{TRIP_STATUS[status]?.label ?? status}</Tag>
);
export const VehicleStatusTag = ({ status }: { status: VehicleStatus }) => (
  <Tag color={VEHICLE_STATUS[status]?.color}>{VEHICLE_STATUS[status]?.label ?? status}</Tag>
);
export const DriverStatusTag = ({ status }: { status: DriverStatus }) => (
  <Tag color={DRIVER_STATUS[status]?.color}>{DRIVER_STATUS[status]?.label ?? status}</Tag>
);
export const SignalTag = ({ status }: { status: SignalStatus }) => (
  <Tag color={SIGNAL_STATUS[status]?.color}>{SIGNAL_STATUS[status]?.label ?? status}</Tag>
);
