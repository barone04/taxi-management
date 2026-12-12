import type { Assignment, Trip, Vehicle, VehicleStatus } from '../types';
import { get, getPage, getWithMeta, send } from './client';

export interface VehicleQuery {
  page?: number;
  pageSize?: number;
  search?: string;
  status?: VehicleStatus;
  brand?: string;
  sortBy?: string;
  sortOrder?: 'asc' | 'desc';
  includeDeactivated?: boolean;
}

export interface VehicleInput {
  vehicleCode?: string;
  licensePlate: string;
  brand: string;
  model: string;
  seatCapacity: number;
  manufactureYear: number;
  color?: string | null;
  status?: 'AVAILABLE' | 'MAINTENANCE' | 'OFFLINE';
  gpsDeviceId?: string | null;
  driverId?: string;
}

export const vehiclesApi = {
  list: (q: VehicleQuery) => getPage<Vehicle>('/vehicles', q),
  get: (id: string) => get<Vehicle>(`/vehicles/${id}`),
  create: (body: VehicleInput) => send<Vehicle>('post', '/vehicles', body),
  update: (id: string, body: Partial<VehicleInput>) => send<Vehicle>('patch', `/vehicles/${id}`, body),
  deactivate: (id: string) => send<Vehicle>('delete', `/vehicles/${id}`),
  assignDriver: (id: string, driverId: string | null, note?: string) =>
    send<Assignment | null>('post', `/vehicles/${id}/assign-driver`, { driverId, note }),
  assignments: (id: string) => get<Assignment[]>(`/vehicles/${id}/assignments`),
  journeys: (id: string, from: string, to: string) =>
    getWithMeta<Trip[], { total: number }>(`/vehicles/${id}/journeys`, { from, to }),
};
