// @vitest-environment jsdom
// Spec: specs/agent-scenery.spec.ts (SEASON_CHOICES, SCENERY_STORAGE_KEYS, SOUTHERN_TIME_ZONES, seasonOn)
// Acceptance: specs/agent-scenery.feature.md (Preference: scenery-on-until-turned-off, scenery-season-by-date)
import { afterEach, describe, expect, test, vi } from 'vitest';
import { isSouthern, SCENERY_STORAGE_KEYS, seasonOn, SOUTHERN_TIME_ZONES, type Season } from '@app/specs/agent-scenery.spec';

/** The preference as a newly loaded chrome page reads it. */
const load = async () => {
  vi.resetModules();
  return import('../scenery');
};

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  localStorage.clear();
});

describe('scenery-on-until-turned-off', () => {
  test('on and automatic with nothing stored, or something unreadable', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2027, 6, 10) });
    vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockReturnValue({ timeZone: 'Europe/Paris' } as Intl.ResolvedDateTimeFormatOptions);
    for (const stored of [null, 'monsoon']) {
      if (stored !== null) for (const key of Object.values(SCENERY_STORAGE_KEYS)) localStorage.setItem(key, stored);
      const scenery = await load();
      expect(scenery.sceneryShown()).toBe(true);
      expect(scenery.seasonChoice()).toBe('automatic');
      expect(scenery.currentScenery()).toBe('summer');
    }
  });

  test('off, and a chosen season, survive a reload, and off keeps the season', async () => {
    let scenery = await load();
    scenery.setSeasonChoice('autumn');
    expect(scenery.currentScenery()).toBe('autumn');
    scenery.setSceneryShown(false);
    expect(scenery.currentScenery()).toBeNull();
    scenery = await load();
    expect(scenery.sceneryShown()).toBe(false);
    expect(scenery.currentScenery()).toBeNull();
    expect(scenery.seasonChoice()).toBe('autumn');
    scenery.setSceneryShown(true);
    expect((await load()).currentScenery()).toBe('autumn');
    // Back to the defaults, nothing is left stored.
    (await load()).setSeasonChoice('automatic');
    expect(localStorage).toHaveLength(0);
  });

  test('storage denied: the choice lasts the session', async () => {
    for (const method of ['getItem', 'setItem', 'removeItem'] as const) {
      vi.spyOn(Storage.prototype, method).mockImplementation(() => {
        throw new Error('Denied');
      });
    }
    const scenery = await load();
    expect(scenery.sceneryShown()).toBe(true);
    scenery.setSeasonChoice('spring');
    expect(scenery.currentScenery()).toBe('spring');
    scenery.setSceneryShown(false);
    expect(scenery.currentScenery()).toBeNull();
  });
});

describe('scenery-season-by-date', () => {
  const MONTHS: readonly (readonly [number, Season, Season])[] = [
    [1, 'winter', 'summer'],
    [2, 'winter', 'summer'],
    [3, 'spring', 'autumn'],
    [4, 'spring', 'autumn'],
    [5, 'spring', 'autumn'],
    [6, 'summer', 'winter'],
    [7, 'summer', 'winter'],
    [8, 'summer', 'winter'],
    [9, 'autumn', 'spring'],
    [10, 'autumn', 'spring'],
    [11, 'autumn', 'spring'],
    [12, 'winter', 'summer'],
  ];

  test('each month, from its first day to its last, north and south', () => {
    for (const [month, north, south] of MONTHS) {
      // Day 0 of the next month is this one's last.
      for (const date of [new Date(2028, month - 1, 1), new Date(2028, month, 0, 23, 59, 59)]) {
        expect(seasonOn(date, 'America/New_York'), date.toString()).toBe(north);
        expect(seasonOn(date, 'Australia/Sydney'), date.toString()).toBe(south);
      }
    }
  });

  test('time zones say which half: one unknown, or none, is the north', () => {
    for (const zone of ['Australia/Perth', 'Antarctica/McMurdo', 'America/Argentina/Ushuaia', 'America/Sao_Paulo', 'Africa/Johannesburg', 'Pacific/Auckland']) expect(isSouthern(zone), zone).toBe(true);
    for (const zone of ['America/Bogota', 'Africa/Lagos', 'Asia/Singapore', 'Pacific/Honolulu', 'Europe/Paris', 'UTC', '']) expect(isSouthern(zone), zone).toBe(false);
  });

  test('every listed time zone is one the platform knows', () => {
    for (const timeZone of SOUTHERN_TIME_ZONES) expect(() => new Intl.DateTimeFormat('en', { timeZone }), timeZone).not.toThrow();
  });
});
