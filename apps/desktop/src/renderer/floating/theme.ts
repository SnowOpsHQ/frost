import { applyColours } from '../apply-colours';

// The theme the user chose in the chrome (`../theme.ts` stores it; both pages are `app://app`), or the system's.
// Only read here: this view may not call the chrome's procedures.
const system = window.matchMedia?.('(prefers-color-scheme: dark)');
const forced = window.matchMedia?.('(forced-colors: active)');

function choice(): string | null {
  try {
    return window.localStorage.getItem('frost.theme');
  } catch {
    return null;
  }
}

function apply(): void {
  const chosen = forced?.matches ? null : choice();
  applyColours(chosen === 'light' || chosen === 'dark' ? chosen : system?.matches ? 'dark' : 'light');
}

apply();
system?.addEventListener('change', apply);
forced?.addEventListener('change', apply);
window.addEventListener('storage', apply);
