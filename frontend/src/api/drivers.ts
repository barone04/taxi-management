import type { Assignment, Driver, DriverStatus } from '../types';
import { get, getPage, send } from './client';

export interface DriverQuery {
  page?: number;
  pageSize?: number;
  search?: string;
  status?: DriverStatus;
  hasVehicle?: boolean;
  licenseExpiringWithinDays?: number;
  sortBy?: string;
  sortOrder?: 'asc' | 'desc';
}

export interface DriverInput {
  driverCode?: string;
  fullName: string;
  phone: string;
  email?: string | null;
  licenseNumber: string;
  licenseExpiryDate: string;
  status?: DriverStatus;
  vehicleId?: string;
  account?: { username: string; password: string };
}

export const driversApi = {
  list: (q: DriverQuery) => getPage<Driver>('/drivers', q),
  get: (id: string) => get<Driver>(`/drivers/${id}`),
  create: (body: DriverInput) => send<Driver>('post', '/drivers', body),
  update: (id: string, body: Partial<DriverInput>) => send<Driver>('patch', `/drivers/${id}`, body),
  deactivate: (id: string) => send<{ id: string }>('delete', `/drivers/${id}`),
  assignVehicle: (id: string, vehicleId: string | null, note?: string) =>
    send<Assignment | null>('post', `/drivers/${id}/assign-vehicle`, { vehicleId, note }),
  assignments: (id: string) => get<Assignment[]>(`/drivers/${id}/assignments`),
};
