import { useState } from 'react';
import { moveChoice } from './settings-choice-keys';
import { currentTheme, setTheme, type Theme } from './theme';

// The Settings view's Appearance section (acceptance `margin.feature.md`, App Settings): the theme, a
// radio group drawn as a segmented control. A local chrome preference: a click applies it at once
// (`theme.ts`), with native Windows colors synced through main.

const THEMES: readonly { readonly id: Theme; readonly label: string }[] = [
  { id: 'system', label: 'System' },
  { id: 'light', label: 'Light' },
  { id: 'dark', label: 'Dark' },
];

export function AppearanceSettings() {
  const [theme, setShown] = useState(currentTheme);
  return (
    <ul className="row-card">
      <li className="row-card-row">
        <span className="row-card-label" id="settings-theme-label">
          Theme
        </span>
        <div className="settings-segmented" role="radiogroup" onKeyDown={(event) => moveChoice(event, true)} aria-labelledby="settings-theme-label">
          {THEMES.map((entry) => (
            <button
              key={entry.id}
              type="button"
              role="radio"
              className="settings-segment"
              data-theme-choice={entry.id}
              aria-checked={entry.id === theme}
              tabIndex={entry.id === theme ? 0 : -1}
              onClick={() => {
                setTheme(entry.id);
                setShown(entry.id);
              }}
            >
              {entry.label}
            </button>
          ))}
        </div>
      </li>
    </ul>
  );
}
