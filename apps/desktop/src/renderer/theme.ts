import type { WindowTheme } from '@app/specs/browser-polish.schema';
import { applyColours } from './apply-colours';
import { actions } from './ipc';

// specs/margin.feature.md. Scope the choice to app:// chrome. Changing Electron's nativeTheme
// globally would also change the pages under inspection, including the results of future audits.
const storageKey = 'frost.theme';
export type Theme = WindowTheme;

function read(): Theme {
  try {
    const value = window.localStorage.getItem(storageKey);
    if (value === 'light' || value === 'dark') return value;
  } catch {
    // Storage may be unavailable. The in-memory choice still works.
  }
  return 'system';
}

let preference = read();
export const currentTheme = () => preference;
const system = window.matchMedia?.('(prefers-color-scheme: dark)');
const forced = window.matchMedia?.('(forced-colors: active)');
const effectivePreference = () => forced?.matches ? 'system' : preference;

function applyTheme() {
  const choice = effectivePreference();
  applyColours(choice === 'system' ? (system?.matches ? 'dark' : 'light') : choice);
}

function applyPreference() {
  applyTheme();
  if (navigator.userAgent.includes('Windows')) void actions.setWindowTheme(effectivePreference());
}

export function setTheme(theme: Theme) {
  preference = theme;
  applyPreference();
  try {
    window.localStorage.setItem(storageKey, theme);
  } catch {
    // Keep this window's choice for the session.
  }
}

// Loaded once before the first React render. No listener to attach on every settings visit.
applyPreference();
system?.addEventListener('change', applyTheme);
forced?.addEventListener('change', applyPreference);
