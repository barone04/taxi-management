import type { Journey, JourneyGap, JourneyStop, JourneySummary, LatLng, Trip, TripStatusHistory } from '../types';
import { get, getPage, send } from './client';

export interface TripQuery {
  page?: number;
  pageSize?: number;
  search?: string;
  sortBy?: string;
  sortOrder?: 'asc' | 'desc';
  tripCode?: string;
  vehicleId?: string;
  licensePlate?: string;
  driverId?: string;
  status?: string;
  date?: string;
  from?: string;
  to?: string;
  timeFrom?: string;
  timeTo?: string;
}

export interface TripInput {
  customerName?: string | null;
  customerPhone?: string | null;
  pickupAddress: string;
  dropoffAddress: string;
  pickupLocation?: LatLng | null;
  dropoffLocation?: LatLng | null;
  notes?: string | null;
  vehicleId?: string;
  driverId?: string;
}

export type TripStatistics = JourneySummary & {
  tripId: string;
  tripCode: string;
  totalDurationSeconds: number;
  recordedDistanceMeters: number | null;
  fareAmount: number | null;
  stops: JourneyStop[];
  gaps: JourneyGap[];
};

export const tripsApi = {
  list: (q: TripQuery) => getPage<Trip>('/trips', q),
  get: (id: string) => get<Trip>(`/trips/${id}`),
  create: (body: TripInput) => send<Trip>('post', '/trips', body),
  update: (id: string, body: Partial<TripInput> & { fareAmount?: number }) => send<Trip>('patch', `/trips/${id}`, body),
  assign: (id: string, body: { vehicleId?: string; driverId?: string }) => send<Trip>('post', `/trips/${id}/assign`, body),
  start: (id: string) => send<Trip>('post', `/trips/${id}/start`, {}),
  complete: (id: string, body: { fareAmount?: number; notes?: string }) => send<Trip>('post', `/trips/${id}/complete`, body),
  cancel: (id: string, reason: string) => send<Trip>('post', `/trips/${id}/cancel`, { reason }),
  route: (id: string, simplify = 0, maxPoints = 5000) => get<{ trip: Trip; journey: Journey }>(`/trips/${id}/route`, { simplify, maxPoints }),
  statistics: (id: string) => get<TripStatistics>(`/trips/${id}/statistics`),
  history: (id: string) => get<TripStatusHistory[]>(`/trips/${id}/status-history`),
};
