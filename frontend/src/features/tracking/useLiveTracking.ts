import { useQuery, useQueryClient } from '@tanstack/react-query';
import { App } from 'antd';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { trackingApi } from '../../api/tracking';
import { useSocketEvent } from '../../hooks/useSocket';
import type { SignalStatus, TrackingMeta, TrackingVehicle, VehicleStatus } from '../../types';

type Cache = { data: TrackingVehicle[]; meta: TrackingMeta };

/**
 * Live vehicle positions: initial snapshot from the REST API, then incremental
 * updates over Socket.IO. Signal status is re-evaluated locally every 5 s so a
 * vehicle turns "LOST" even if no event arrives.
 */
export function useLiveTracking() {
  const qc = useQueryClient();
  const { notification } = App.useApp();
  const query = useQuery({ queryKey: ['tracking', 'vehicles'], queryFn: () => trackingApi.list(), refetchInterval: 60_000 });
  const [now, setNow] = useState(Date.now());
  const [lastEventAt, setLastEventAt] = useState<number | null>(null);
  const invalidateTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 5000);
    return () => clearInterval(t);
  }, []);

  const patch = useCallback(
    (vehicleId: string, fn: (v: TrackingVehicle) => TrackingVehicle) =>
      qc.setQueryData<Cache>(['tracking', 'vehicles'], (old) =>
        old ? { ...old, data: old.data.map((v) => (v.vehicleId === vehicleId ? fn(v) : v)) } : old,
      ),
    [qc],
  );

  useSocketEvent<TrackingVehicle>(
    'vehicle:position',
    useCallback(
      (snap) => {
        setLastEventAt(Date.now());
        qc.setQueryData<Cache>(['tracking', 'vehicles'], (old) => {
          if (!old) return old;
          const exists = old.data.some((v) => v.vehicleId === snap.vehicleId);
          return { ...old, data: exists ? old.data.map((v) => (v.vehicleId === snap.vehicleId ? { ...v, ...snap } : v)) : [...old.data, snap] };
        });
        qc.setQueryData<TrackingVehicle>(['tracking', 'one', snap.vehicleId], (old) => {
          if (!old || !snap.position) return old;
          const trail = [...(old.trail ?? []), { lat: snap.position.lat, lng: snap.position.lng, speedKmh: snap.position.speedKmh, heading: snap.position.heading, recordedAt: snap.position.recordedAt }];
          return { ...old, ...snap, trail: trail.slice(-1500) };
        });
      },
      [qc],
    ),
  );

  useSocketEvent<{ vehicleId: string; status: VehicleStatus }>(
    'vehicle:status',
    useCallback((e) => patch(e.vehicleId, (v) => ({ ...v, status: e.status })), [patch]),
  );

  useSocketEvent<{ vehicleId: string; licensePlate: string; status: SignalStatus; previousStatus: SignalStatus }>(
    'vehicle:signal',
    useCallback(
      (e) => {
        if (e.status === 'LOST') {
          notification.warning({ title: 'Mất tín hiệu GPS', description: `Xe ${e.licensePlate} không gửi tín hiệu GPS quá thời gian cấu hình`, placement: 'bottomRight' });
        } else if (e.status === 'ONLINE' && e.previousStatus === 'LOST') {
          notification.success({ title: 'Có tín hiệu trở lại', description: `Xe ${e.licensePlate} đã có tín hiệu GPS`, placement: 'bottomRight', duration: 3 });
        }
      },
      [notification],
    ),
  );

  useSocketEvent(
    'trip:updated',
    useCallback(() => {
      if (invalidateTimer.current) clearTimeout(invalidateTimer.current);
      invalidateTimer.current = setTimeout(() => qc.invalidateQueries({ queryKey: ['tracking'] }), 500);
    }, [qc]),
  );

  const threshold = query.data?.meta.signalLostSeconds ?? 120;
  const vehicles = useMemo(
    () =>
      (query.data?.data ?? []).map((v) => {
        const at = v.position?.recordedAt ? new Date(v.position.recordedAt).getTime() : null;
        const age = at === null ? null : Math.max(0, Math.round((now - at) / 1000));
        const status: SignalStatus = age === null ? 'NO_DATA' : age > threshold ? 'LOST' : 'ONLINE';
        return { ...v, signal: { ...v.signal, status, ageSeconds: age, thresholdSeconds: threshold } };
      }),
    [query.data, now, threshold],
  );

  return { query, vehicles, threshold, lastEventAt, now };
}
