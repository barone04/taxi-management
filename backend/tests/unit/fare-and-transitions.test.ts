import { describe, expect, it } from 'vitest';
import { TRANSITIONS } from '../../src/modules/trips/trips.service';
import { computeFare, SETTING_DEFAULTS, type Settings } from '../../src/services/settings.service';

const S = { ...SETTING_DEFAULTS } as Settings; // base 12 000, 15 000 / km, 500 / min

describe('computeFare', () => {
  it('base + per km + per minute', () => {
    expect(computeFare(S, 5000, 600)).toBe(12_000 + 75_000 + 5_000);
  });

  it('rounds to the nearest 1 000 VND', () => {
    // 12 000 + 18 510 + 508.33 = 31 018.33
    expect(computeFare(S, 1234, 61)).toBe(31_000);
    // 12 000 + 22 500 = 34 500 -> half rounds up
    expect(computeFare(S, 1500, 0)).toBe(35_000);
    // 12 000 + 14 985 + 0 = 26 985
    expect(computeFare(S, 999, 0)).toBe(27_000);
  });

  it('is the base amount for a zero trip and uses the given settings', () => {
    expect(computeFare(S, 0, 0)).toBe(12_000);
    expect(computeFare({ ...S, 'fare.baseAmount': 0, 'fare.perKm': 10_000, 'fare.perMinute': 0 }, 2500, 999)).toBe(25_000);
  });
});

describe('trip state machine (TRANSITIONS)', () => {
  it('terminal states have no outgoing transitions', () => {
    expect(TRANSITIONS.COMPLETED).toEqual([]);
    expect(TRANSITIONS.CANCELLED).toEqual([]);
  });

  it('defines the expected lifecycle', () => {
    expect(TRANSITIONS.PENDING).toEqual(expect.arrayContaining(['ASSIGNED', 'CANCELLED']));
    expect(TRANSITIONS.PENDING).not.toContain('IN_PROGRESS');
    expect(TRANSITIONS.PENDING).not.toContain('COMPLETED');
    expect(TRANSITIONS.ASSIGNED).toEqual(expect.arrayContaining(['ASSIGNED', 'IN_PROGRESS', 'CANCELLED']));
    expect(TRANSITIONS.ASSIGNED).not.toContain('COMPLETED');
    expect(TRANSITIONS.IN_PROGRESS).toEqual(expect.arrayContaining(['COMPLETED', 'CANCELLED']));
    expect(TRANSITIONS.IN_PROGRESS).not.toContain('ASSIGNED');
  });

  it('covers every status and never transitions back to PENDING', () => {
    expect(Object.keys(TRANSITIONS).sort()).toEqual(['ASSIGNED', 'CANCELLED', 'COMPLETED', 'IN_PROGRESS', 'PENDING']);
    for (const targets of Object.values(TRANSITIONS)) expect(targets).not.toContain('PENDING');
  });
});
