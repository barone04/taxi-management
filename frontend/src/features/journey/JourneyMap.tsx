import { Fragment, useMemo } from 'react';
import { CircleMarker, Marker, Polyline, Popup, Tooltip } from 'react-leaflet';
import { arrowIcon, BaseMap, FitBounds, MapResizer, pinIcon, vehicleIcon } from '../../components/map';
import type { Journey } from '../../types';
import { fmtDateTime, fmtDuration, fmtSpeed, fmtTime } from '../../utils/format';
import type { PlaybackFrame } from './usePlayback';

export interface MapLayers {
  points: boolean;
  arrows: boolean;
  stops: boolean;
  anomalies: boolean;
}

/**
 * Draws a journey exactly as recorded:
 *  - solid blue  = actual GPS path
 *  - dashed red  = ESTIMATED straight line across a signal-loss gap (not a real path)
 *  - start / end pins, stops, direction arrows, GPS points with time & speed tooltips
 */
export function JourneyMap({ journey, frame, layers, fitKey, onPointClick }: { journey: Journey; frame: PlaybackFrame | null; layers: MapLayers; fitKey: string; onPointClick?: (t: number) => void }) {
  const actual = journey.geojson.features.filter((f) => f.properties.kind === 'actual' && f.geometry.type === 'LineString');
  const estimated = journey.geojson.features.filter((f) => f.properties.kind === 'estimated' && f.geometry.type === 'LineString');
  const start = journey.points[0];
  const end = journey.points[journey.points.length - 1];

  const bounds = useMemo(() => journey.points.map((p) => [p.lat, p.lng] as [number, number]), [journey.points]);

  // direction arrows roughly every 400 m
  const arrows = useMemo(() => {
    const out: typeof journey.points = [];
    let lastD = -Infinity;
    for (const p of journey.points) {
      if (p.distanceFromStart - lastD >= 400 && p.heading !== null) {
        out.push(p);
        lastD = p.distanceFromStart;
      }
    }
    return out;
  }, [journey.points]);

  // thin GPS dots (at most ~1500 to keep the canvas fast)
  const dots = useMemo(() => {
    const step = Math.max(1, Math.ceil(journey.points.length / 1500));
    return journey.points.filter((_, i) => i % step === 0);
  }, [journey.points]);

  const travelled = frame ? journey.points.slice(0, frame.index + 1).map((p) => [p.lat, p.lng] as [number, number]).concat([[frame.lat, frame.lng]]) : [];

  return (
    <BaseMap zoom={13}>
      <MapResizer dep={fitKey} />
      <FitBounds points={bounds} fitKey={fitKey} />
      {actual.map((f, i) => (
        <Polyline key={`a${i}`} positions={(f.geometry.coordinates as number[][]).map(([lng, lat]) => [lat, lng])} pathOptions={{ color: '#2563eb', weight: 5, opacity: 0.75 }}>
          <Tooltip sticky className="compact">Đường đi thực tế (GPS)</Tooltip>
        </Polyline>
      ))}
      {estimated.map((f, i) => (
        <Polyline key={`e${i}`} positions={(f.geometry.coordinates as number[][]).map(([lng, lat]) => [lat, lng])} pathOptions={{ color: '#dc2626', weight: 4, dashArray: '8 8', opacity: 0.9 }}>
          <Tooltip sticky>
            <b>Đoạn ước tính – mất tín hiệu GPS</b>
            <br />
            {fmtTime(f.properties.startTime as string)} → {fmtTime(f.properties.endTime as string)} ({fmtDuration(f.properties.durationSeconds as number)})
          </Tooltip>
        </Polyline>
      ))}
      {travelled.length > 1 && <Polyline positions={travelled} pathOptions={{ color: '#16a34a', weight: 5, opacity: 0.9 }} />}
      {layers.arrows && arrows.map((p) => <Marker key={`h${p.id}`} position={[p.lat, p.lng]} icon={arrowIcon(p.heading ?? 0)} interactive={false} />)}
      {layers.points &&
        dots.map((p) => (
          <CircleMarker
            key={`p${p.id}`}
            center={[p.lat, p.lng]}
            radius={3}
            pathOptions={{ color: '#1e3a8a', weight: 1, fillColor: '#fff', fillOpacity: 1 }}
            eventHandlers={{ click: () => onPointClick?.(new Date(p.t).getTime()) }}
          >
            <Tooltip className="compact">
              {fmtDateTime(p.t, true)} · {fmtSpeed(p.speedKmh)}
            </Tooltip>
          </CircleMarker>
        ))}
      {layers.anomalies &&
        journey.anomalies.map((a) => (
          <CircleMarker key={`x${a.id}`} center={[a.lat, a.lng]} radius={5} pathOptions={{ color: '#a21caf', weight: 2, fillOpacity: 0.2 }}>
            <Tooltip className="compact">
              Điểm bị loại ({a.flag === 'OUTLIER' ? 'bất thường' : a.flag === 'LOW_ACCURACY' ? 'sai số lớn' : 'trùng lặp'}) · {fmtTime(a.t)}
            </Tooltip>
          </CircleMarker>
        ))}
      {layers.stops &&
        journey.stops.map((s, i) => (
          <Fragment key={`s${i}`}>
            <CircleMarker center={[s.lat, s.lng]} radius={10} pathOptions={{ color: '#ea580c', fillColor: '#fb923c', fillOpacity: 0.6, weight: 2 }}>
              <Popup>
                <b>Điểm dừng #{i + 1}</b>
                <br />
                {fmtTime(s.startTime)} – {fmtTime(s.endTime)}
                <br />
                Thời gian dừng: {fmtDuration(s.durationSeconds)}
              </Popup>
            </CircleMarker>
          </Fragment>
        ))}
      {start && (
        <Marker position={[start.lat, start.lng]} icon={pinIcon('#16a34a', 'A')}>
          <Popup>
            <b>Điểm bắt đầu</b>
            <br />
            {fmtDateTime(start.t, true)}
          </Popup>
        </Marker>
      )}
      {end && end !== start && (
        <Marker position={[end.lat, end.lng]} icon={pinIcon('#dc2626', 'B')}>
          <Popup>
            <b>Điểm kết thúc</b>
            <br />
            {fmtDateTime(end.t, true)}
          </Popup>
        </Marker>
      )}
      {frame && <Marker position={[frame.lat, frame.lng]} icon={vehicleIcon(frame.inGap ? '#64748b' : '#1d4ed8', frame.heading, { selected: true, lost: frame.inGap })} zIndexOffset={2000} />}
    </BaseMap>
  );
}
