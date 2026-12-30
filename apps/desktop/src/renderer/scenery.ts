import { useSyncExternalStore } from 'react';
import { SCENERY_STORAGE_KEYS, SEASONS, seasonOn, type Season, type SeasonChoice } from '@app/specs/agent-scenery.spec';

// specs/agent-scenery.feature.md, Preference. The message box's seasonal scenery: a chrome preference, kept as the
// theme is (`theme.ts`). App Settings writes it and an open Agent Panel follows at once.
const OFF = 'off';

function read(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    // Storage may be unavailable. The in-memory choice still works.
    return null;
  }
}

function store(key: string, value: string | null): void {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  } catch {
    // Keep this window's choice for the session.
  }
}

let shown = read(SCENERY_STORAGE_KEYS.shown) !== OFF;
let choice: SeasonChoice = SEASONS.find((season) => season === read(SCENERY_STORAGE_KEYS.season)) ?? 'automatic';
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((listener) => listener());

export const sceneryShown = () => shown;
export const seasonChoice = () => choice;

export function setSceneryShown(next: boolean): void {
  shown = next;
  store(SCENERY_STORAGE_KEYS.shown, next ? null : OFF);
  changed();
}

export function setSeasonChoice(next: SeasonChoice): void {
  choice = next;
  store(SCENERY_STORAGE_KEYS.season, next === 'automatic' ? null : next);
  changed();
}

/** The season to draw now, or `null` when the scenery is off. */
export function currentScenery(): Season | null {
  if (!shown) return null;
  return choice === 'automatic' ? seasonOn(new Date(), Intl.DateTimeFormat().resolvedOptions().timeZone) : choice;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** `currentScenery()`, read again whenever the reader draws (a month can turn while the panel is open). */
export const useScenery = (): Season | null => useSyncExternalStore(subscribe, currentScenery);
