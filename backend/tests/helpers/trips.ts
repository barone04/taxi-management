import { api, bearer } from './api';

const MIN = 60_000;

/** Create a trip through the API (assigned immediately when vehicle + driver are given). */
export async function createTrip(
  token: string,
  opts: { vehicleId?: string; driverId?: string; requestedAt?: Date; customerName?: string } = {},
) {
  const res = await api()
    .post('/api/trips')
    .set(bearer(token))
    .send({
      pickupAddress: '1 Le Loi, Quan 1',
      dropoffAddress: '200 Nguyen Van Linh, Quan 7',
      pickupLocation: { lat: 10.772, lng: 106.698 },
      dropoffLocation: { lat: 10.73, lng: 106.72 },
      customerName: opts.customerName ?? 'Khach Test',
      ...(opts.requestedAt ? { requestedAt: opts.requestedAt.toISOString() } : {}),
      ...(opts.vehicleId ? { vehicleId: opts.vehicleId } : {}),
      ...(opts.driverId ? { driverId: opts.driverId } : {}),
    });
  if (res.status !== 201) throw new Error(`createTrip failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.data as { id: string; tripCode: string; status: string };
}

/** Assigned trip that was requested 1 h ago and started at `startedAt`. */
export async function createStartedTrip(token: string, vehicleId: string, driverId: string, startedAt: Date) {
  const trip = await createTrip(token, { vehicleId, driverId, requestedAt: new Date(startedAt.getTime() - 60 * MIN) });
  const res = await api().post(`/api/trips/${trip.id}/start`).set(bearer(token)).send({ startedAt: startedAt.toISOString() });
  if (res.status !== 200) throw new Error(`start failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.data as { id: string; tripCode: string; status: string; startedAt: string };
}
