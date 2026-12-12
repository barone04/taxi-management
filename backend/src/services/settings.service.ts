import { prisma } from '../database/prisma';

/**
 * Runtime-configurable thresholds stored in the `system_settings` table.
 * Values are cached briefly to avoid a query per GPS point.
 */
export const SETTING_DEFAULTS = {
  'journey.stopSpeedKmh': 3,
  'journey.stopMinSeconds': 120,
  'journey.signalGapSeconds': 60,
  'journey.maxAccuracyMeters': 100,
  'journey.maxSpeedKmh': 160,
  'tracking.signalLostSeconds': 120,
  'gps.retentionDays': 730,
  'gps.maxFutureSkewSeconds': 300,
  'fare.baseAmount': 12000,
  'fare.perKm': 15000,
  'fare.perMinute': 500,
} as const;

export type SettingKey = keyof typeof SETTING_DEFAULTS;
export type Settings = { [K in SettingKey]: number };

export const SETTING_LIMITS: Record<SettingKey, [number, number]> = {
  'journey.stopSpeedKmh': [0, 30],
  'journey.stopMinSeconds': [10, 3600],
  'journey.signalGapSeconds': [10, 3600],
  'journey.maxAccuracyMeters': [5, 5000],
  'journey.maxSpeedKmh': [30, 400],
  'tracking.signalLostSeconds': [15, 86400],
  'gps.retentionDays': [0, 3650],
  'gps.maxFutureSkewSeconds': [0, 86400],
  'fare.baseAmount': [0, 10_000_000],
  'fare.perKm': [0, 10_000_000],
  'fare.perMinute': [0, 10_000_000],
};

const TTL_MS = 10_000;
let cache: { at: number; value: Settings } | null = null;

export async function getSettings(force = false): Promise<Settings> {
  if (!force && cache && Date.now() - cache.at < TTL_MS) return cache.value;
  const rows = await prisma.systemSetting.findMany();
  const value = { ...SETTING_DEFAULTS } as Settings;
  for (const r of rows) {
    if (r.key in value && typeof r.value === 'number') value[r.key as SettingKey] = r.value;
  }
  cache = { at: Date.now(), value };
  return value;
}

export function invalidateSettingsCache() {
  cache = null;
}

export function journeyConfigFrom(s: Settings) {
  return {
    stopSpeedKmh: s['journey.stopSpeedKmh'],
    stopMinSeconds: s['journey.stopMinSeconds'],
    signalGapSeconds: s['journey.signalGapSeconds'],
    maxAccuracyMeters: s['journey.maxAccuracyMeters'],
    maxSpeedKmh: s['journey.maxSpeedKmh'],
  };
}

/** Fare = base + per km + per minute, rounded to the nearest 1 000 VND. */
export function computeFare(s: Settings, distanceMeters: number, durationSeconds: number) {
  const raw =
    s['fare.baseAmount'] + (s['fare.perKm'] * distanceMeters) / 1000 + (s['fare.perMinute'] * durationSeconds) / 60;
  return Math.round(raw / 1000) * 1000;
}
