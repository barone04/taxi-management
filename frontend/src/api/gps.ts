import type { GpsDevice, Journey, Paged } from '../types';
import { get, getPage, send } from './client';

export interface VehicleHistory {
  vehicle: { id: string; vehicleCode: string; licensePlate: string; brand: string; model: string };
  from: string;
  to: string;
  trips: Array<{ id: string; tripCode: string; status: string; startedAt: string | null; endedAt: string | null; driver: { fullName: string } | null }>;
  journey: Journey;
}

export const gpsApi = {
  history: (vehicleId: string, from: string, to: string, simplify = 5, maxPoints = 5000) =>
    get<VehicleHistory>(`/gps/vehicles/${vehicleId}/history`, { from, to, simplify, maxPoints, format: 'journey' }),
  sendPosition: (body: { latitude: number; longitude: number; speed?: number; heading?: number; accuracy?: number; altitude?: number; recordedAt: string }) =>
    send<{ accepted: number; duplicates: number }>('post', '/gps/positions', body),
};

export interface DeviceQuery {
  page?: number;
  pageSize?: number;
  search?: string;
  status?: string;
  attached?: boolean;
  sortBy?: string;
  sortOrder?: 'asc' | 'desc';
}

export const devicesApi = {
  list: (q: DeviceQuery): Promise<Paged<GpsDevice>> => getPage<GpsDevice>('/gps-devices', q),
  create: (body: { deviceCode: string; imei: string; vehicleId?: string; status?: string }) => send<GpsDevice>('post', '/gps-devices', body),
  update: (id: string, body: { imei?: string; vehicleId?: string | null; status?: string }) => send<GpsDevice>('patch', `/gps-devices/${id}`, body),
  rotateKey: (id: string) => send<GpsDevice>('post', `/gps-devices/${id}/rotate-key`),
  revoke: (id: string) => send<GpsDevice>('delete', `/gps-devices/${id}`),
  get: (id: string) => get<GpsDevice>(`/gps-devices/${id}`),
};
