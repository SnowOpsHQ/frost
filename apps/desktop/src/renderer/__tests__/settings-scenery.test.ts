// @vitest-environment jsdom
// Spec: specs/agent-scenery.spec.ts (SCENERY_TEXT, SCENERY_TEST_IDS, SEASON_CHOICES)
// Acceptance: specs/agent-scenery.feature.md (Preference: scenery-settings)
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { SCENERY_TEST_IDS, SCENERY_TEXT, SEASON_CHOICES, SEASONS } from '@app/specs/agent-scenery.spec';

vi.mock('../ipc', () => ({ actions: { setWindowTheme: vi.fn() } }));
const { AppearanceSettings } = await import('../settings-appearance');
const { useScenery } = await import('../scenery');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
/** What an open Agent Panel draws. */
const Panel = () => createElement('output', null, useScenery() ?? 'none');
const drawn = () => host.querySelector('output')!.textContent;
const toggle = () => host.querySelector<HTMLButtonElement>(`[data-testid="${SCENERY_TEST_IDS.switch}"]`)!;
const season = () => host.querySelector<HTMLSelectElement>(`[data-testid="${SCENERY_TEST_IDS.season}"]`)!;
const text = (ids: string | null) => ids!.split(' ').map((id) => document.getElementById(id)!.textContent).join(' ');

beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => root.render(createElement('div', null, createElement(AppearanceSettings), createElement(Panel))));
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  localStorage.clear();
});

test('scenery-settings', () => {
  // On by default, named and explained.
  expect(toggle().getAttribute('role')).toBe('switch');
  expect(toggle().getAttribute('aria-checked')).toBe('true');
  expect(text(toggle().getAttribute('aria-labelledby'))).toBe(SCENERY_TEXT.switchLabel);
  expect(text(toggle().getAttribute('aria-describedby'))).toBe(SCENERY_TEXT.switchHelp);
  expect(season().labels[0]!.textContent).toBe(SCENERY_TEXT.seasonLabel);
  expect(text(season().getAttribute('aria-describedby'))).toBe(SCENERY_TEXT.seasonHelp);
  expect([...season().options].map((option) => [option.value, option.textContent])).toEqual(SEASON_CHOICES.map((choice) => [choice, SCENERY_TEXT.choices[choice]]));
  expect(season().value).toBe('automatic');
  expect(SEASONS).toContain(drawn());

  // Each applies at once.
  for (const choice of SEASONS) {
    act(() => {
      season().value = choice;
      season().dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(drawn()).toBe(choice);
  }
  act(() => toggle().click());
  expect(toggle().getAttribute('aria-checked')).toBe('false');
  expect(drawn()).toBe('none');
  expect(season().disabled).toBe(true);
  expect(season().value).toBe('autumn');
  act(() => toggle().click());
  expect(drawn()).toBe('autumn');
  expect(season().disabled).toBe(false);
});
