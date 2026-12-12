import type { TrackingMeta, TrackingVehicle } from '../types';
import { get, getWithMeta } from './client';

export const trackingApi = {
  list: (q: { status?: string; search?: string; signal?: string } = {}) =>
    getWithMeta<TrackingVehicle[], TrackingMeta>('/tracking/vehicles', q),
  one: (id: string, trailMinutes = 15) => get<TrackingVehicle>(`/tracking/vehicles/${id}`, { trailMinutes }),
};
