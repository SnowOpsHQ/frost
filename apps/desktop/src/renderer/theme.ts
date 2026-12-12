// specs/margin.feature.md. Scope the choice to app:// chrome. Changing Electron's nativeTheme
// globally would also change the pages under inspection, including the results of future audits.
const storageKey = 'frost.theme';
export type Theme = 'system' | 'light' | 'dark';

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

function applyTheme() {
  document.documentElement.dataset.theme = preference === 'system' ? (system?.matches ? 'dark' : 'light') : preference;
}

export function setTheme(theme: Theme) {
  preference = theme;
  applyTheme();
  try {
    window.localStorage.setItem(storageKey, theme);
  } catch {
    // Keep this window's choice for the session.
  }
}

// Loaded once before the first React render. No listener to attach on every settings visit.
applyTheme();
system?.addEventListener('change', applyTheme);
