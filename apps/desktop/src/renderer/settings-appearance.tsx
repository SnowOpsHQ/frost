import { useState } from 'react';
import { SCENERY_TEST_IDS, SCENERY_TEXT, SEASON_CHOICES, type SeasonChoice } from '@app/specs/agent-scenery.spec';
import { sceneryShown, seasonChoice, setSceneryShown, setSeasonChoice } from './scenery';
import { moveChoice } from './settings-choice-keys';
import { currentTheme, setTheme, type Theme } from './theme';

// The Settings view's Appearance section (acceptance `margin.feature.md`, App Settings): the theme, a
// radio group drawn as a segmented control. A local chrome preference: a click applies it at once
// (`theme.ts`), with native Windows colors synced through main. Under it, the message box's seasonal scenery
// (`agent-scenery.feature.md`, `scenery.ts`): its switch, and which season it shows.

const THEMES: readonly { readonly id: Theme; readonly label: string }[] = [
  { id: 'system', label: 'System' },
  { id: 'light', label: 'Light' },
  { id: 'dark', label: 'Dark' },
];

export function AppearanceSettings() {
  const [theme, setShown] = useState(currentTheme);
  const [scenery, setScenery] = useState(sceneryShown);
  const [season, setSeason] = useState(seasonChoice);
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
      <li className="row-card-row">
        <div className="row-card-text">
          <span className="row-card-label" id="settings-scenery-label">
            {SCENERY_TEXT.switchLabel}
          </span>
          <span className="row-card-help" id="settings-scenery-help">
            {SCENERY_TEXT.switchHelp}
          </span>
        </div>
        <button
          type="button"
          role="switch"
          className="settings-switch"
          data-testid={SCENERY_TEST_IDS.switch}
          aria-checked={scenery}
          aria-labelledby="settings-scenery-label"
          aria-describedby="settings-scenery-help"
          onClick={() => {
            setSceneryShown(!scenery);
            setScenery(!scenery);
          }}
        >
          <span className="settings-switch-knob" aria-hidden="true" />
        </button>
      </li>
      <li className="row-card-row">
        <div className="row-card-text">
          <label className="row-card-label" htmlFor="settings-scenery-season">
            {SCENERY_TEXT.seasonLabel}
          </label>
          <span className="row-card-help" id="settings-scenery-season-help">
            {SCENERY_TEXT.seasonHelp}
          </span>
        </div>
        <select
          id="settings-scenery-season"
          className="settings-data-source-select"
          data-testid={SCENERY_TEST_IDS.season}
          value={season}
          disabled={!scenery}
          aria-describedby="settings-scenery-season-help"
          onChange={(event) => {
            const next = event.target.value as SeasonChoice;
            setSeasonChoice(next);
            setSeason(next);
          }}
        >
          {SEASON_CHOICES.map((choice) => (
            <option key={choice} value={choice}>
              {SCENERY_TEXT.choices[choice]}
            </option>
          ))}
        </select>
      </li>
    </ul>
  );
}
