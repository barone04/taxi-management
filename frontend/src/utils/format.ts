import dayjs from 'dayjs';
import timezone from 'dayjs/plugin/timezone';
import utc from 'dayjs/plugin/utc';
import relativeTime from 'dayjs/plugin/relativeTime';
import 'dayjs/locale/vi';

dayjs.extend(utc);
dayjs.extend(timezone);
dayjs.extend(relativeTime);
dayjs.locale('vi');

/** All data is stored in UTC; the UI always displays Asia/Ho_Chi_Minh time. */
export const APP_TZ = 'Asia/Ho_Chi_Minh';
dayjs.tz.setDefault(APP_TZ);

export const toLocal = (v: string | Date | null | undefined) => (v ? dayjs(v).tz(APP_TZ) : null);

export function fmtDateTime(v: string | Date | null | undefined, withSeconds = false) {
  const d = toLocal(v);
  return d ? d.format(withSeconds ? 'DD/MM/YYYY HH:mm:ss' : 'DD/MM/YYYY HH:mm') : '—';
}
export const fmtDate = (v: string | Date | null | undefined) => toLocal(v)?.format('DD/MM/YYYY') ?? '—';
export const fmtTime = (v: string | Date | null | undefined) => toLocal(v)?.format('HH:mm:ss') ?? '—';
export const fromNow = (v: string | Date | null | undefined) => (v ? dayjs(v).fromNow() : '—');

export function fmtDistance(m: number | null | undefined) {
  if (m === null || m === undefined) return '—';
  return m >= 1000 ? `${(m / 1000).toLocaleString('vi-VN', { maximumFractionDigits: 2 })} km` : `${Math.round(m)} m`;
}

export function fmtDuration(sec: number | null | undefined) {
  if (sec === null || sec === undefined) return '—';
  const s = Math.max(0, Math.round(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  if (h) return `${h} giờ ${m} phút`;
  if (m) return `${m} phút${r ? ` ${r} giây` : ''}`;
  return `${r} giây`;
}

export const fmtSpeed = (v: number | null | undefined) => (v === null || v === undefined ? '—' : `${v.toLocaleString('vi-VN', { maximumFractionDigits: 1 })} km/h`);

export const fmtMoney = (v: number | null | undefined) =>
  v === null || v === undefined ? '—' : v.toLocaleString('vi-VN', { style: 'currency', currency: 'VND', maximumFractionDigits: 0 });

export const fmtNumber = (v: number | null | undefined, digits = 0) =>
  v === null || v === undefined ? '—' : v.toLocaleString('vi-VN', { maximumFractionDigits: digits });

export const fmtCoord = (lat?: number, lng?: number) =>
  lat === undefined || lng === undefined ? '—' : `${lat.toFixed(6)}, ${lng.toFixed(6)}`;

export function headingLabel(deg: number | null | undefined) {
  if (deg === null || deg === undefined) return '—';
  const dirs = ['Bắc', 'Đông Bắc', 'Đông', 'Đông Nam', 'Nam', 'Tây Nam', 'Tây', 'Tây Bắc'];
  return `${Math.round(deg)}° (${dirs[Math.round(deg / 45) % 8]})`;
}

export { dayjs };
