import { Segmented } from 'antd';
import { Marker, useMapEvents } from 'react-leaflet';
import { useState } from 'react';
import { BaseMap, FitBounds, pinIcon } from '../../components/map';
import type { LatLng } from '../../types';

/** Click on the map to set pickup / dropoff coordinates. */
export function LocationPicker({
  pickup,
  dropoff,
  onChange,
}: {
  pickup: LatLng | null;
  dropoff: LatLng | null;
  onChange: (which: 'pickup' | 'dropoff', p: LatLng) => void;
}) {
  const [mode, setMode] = useState<'pickup' | 'dropoff'>('pickup');
  const pts = [pickup, dropoff].filter(Boolean).map((p) => [p!.lat, p!.lng] as [number, number]);
  return (
    <div>
      <div className="mb-2 flex items-center gap-2 text-sm text-slate-500">
        Nhấp lên bản đồ để chọn:
        <Segmented size="small" value={mode} onChange={(v) => setMode(v as 'pickup' | 'dropoff')} options={[{ label: 'Điểm đón', value: 'pickup' }, { label: 'Điểm trả', value: 'dropoff' }]} />
      </div>
      <div className="overflow-hidden rounded-lg border border-slate-200" style={{ height: 260 }}>
        <BaseMap zoom={12}>
          <ClickHandler
            onClick={(p) => {
              onChange(mode, p);
              if (mode === 'pickup' && !dropoff) setMode('dropoff');
            }}
          />
          <FitBounds points={pts} fitKey={pts.length ? 'init' : 'none'} />
          {pickup && <Marker position={[pickup.lat, pickup.lng]} icon={pinIcon('#16a34a', 'Đ')} />}
          {dropoff && <Marker position={[dropoff.lat, dropoff.lng]} icon={pinIcon('#dc2626', 'T')} />}
        </BaseMap>
      </div>
    </div>
  );
}

function ClickHandler({ onClick }: { onClick: (p: LatLng) => void }) {
  useMapEvents({ click: (e) => onClick({ lat: +e.latlng.lat.toFixed(6), lng: +e.latlng.lng.toFixed(6) }) });
  return null;
}
