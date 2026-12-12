import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { useEffect, type ReactNode } from 'react';
import { MapContainer, TileLayer, useMap } from 'react-leaflet';
import { DEFAULT_CENTER } from '../utils/constants';

/** Base OpenStreetMap map (canvas renderer for many vectors). */
export function BaseMap({ children, className, zoom = 12 }: { children?: ReactNode; className?: string; zoom?: number }) {
  return (
    <MapContainer center={DEFAULT_CENTER} zoom={zoom} preferCanvas className={className ?? 'h-full w-full'} zoomControl>
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        maxZoom={19}
      />
      {children}
    </MapContainer>
  );
}

/** Fit the map to a set of coordinates whenever the key changes. */
export function FitBounds({ points, fitKey }: { points: Array<[number, number]>; fitKey: string }) {
  const map = useMap();
  useEffect(() => {
    if (!points.length) return;
    if (points.length === 1) map.setView(points[0], 15);
    else map.fitBounds(L.latLngBounds(points), { padding: [40, 40] });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitKey]);
  return null;
}

/** Invalidate the map size after container resizes (drawers, panels). */
export function MapResizer({ dep }: { dep: unknown }) {
  const map = useMap();
  useEffect(() => {
    const t = setTimeout(() => map.invalidateSize(), 250);
    return () => clearTimeout(t);
  }, [dep, map]);
  return null;
}

/** Vehicle marker: an arrow rotated to the heading, coloured by status. */
export function vehicleIcon(color: string, heading: number | null | undefined, opts: { lost?: boolean; selected?: boolean; label?: string } = {}) {
  const size = opts.selected ? 38 : 30;
  const rot = heading ?? 0;
  const arrow = heading === null || heading === undefined
    ? `<circle cx="16" cy="16" r="7" fill="${color}" stroke="white" stroke-width="2.5"/>`
    : `<path d="M16 3 L26 27 L16 21 L6 27 Z" fill="${color}" stroke="white" stroke-width="2" stroke-linejoin="round" transform="rotate(${rot} 16 16)"/>`;
  const ring = opts.lost ? `<circle cx="16" cy="16" r="14" fill="none" stroke="#dc2626" stroke-width="2" stroke-dasharray="4 3"/>` : '';
  const halo = opts.selected ? `<circle cx="16" cy="16" r="15" fill="${color}" opacity="0.18"/>` : '';
  const label = opts.label
    ? `<div style="position:absolute;top:${size}px;left:50%;transform:translateX(-50%);white-space:nowrap;font:600 11px system-ui;background:white;border-radius:4px;padding:0 4px;box-shadow:0 1px 3px #0004;color:#0f172a">${opts.label}</div>`
    : '';
  return L.divIcon({
    className: 'vehicle-icon',
    html: `<div style="position:relative;width:${size}px;height:${size}px"><svg width="${size}" height="${size}" viewBox="0 0 32 32">${halo}${ring}${arrow}</svg>${label}</div>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
  });
}

export function pinIcon(color: string, text: string) {
  return L.divIcon({
    className: 'pin-icon',
    html: `<div style="background:${color};color:white;font:700 12px system-ui;width:26px;height:26px;border-radius:50% 50% 50% 0;transform:rotate(-45deg);display:flex;align-items:center;justify-content:center;border:2px solid white;box-shadow:0 1px 4px #0006"><span style="transform:rotate(45deg)">${text}</span></div>`,
    iconSize: [26, 26],
    iconAnchor: [13, 26],
  });
}

export function arrowIcon(heading: number, color = '#1d4ed8') {
  return L.divIcon({
    className: 'arrow-icon',
    html: `<svg width="14" height="14" viewBox="0 0 14 14" style="transform:rotate(${heading}deg)"><path d="M7 1 L12 12 L7 9 L2 12 Z" fill="${color}" stroke="white" stroke-width="1"/></svg>`,
    iconSize: [14, 14],
    iconAnchor: [7, 7],
  });
}
