// @vitest-environment jsdom
// Spec: specs/screenshot.spec.ts (ScreenshotEntry: type only)
// Acceptance: specs/screenshot.feature.md (Editing: screenshot-editor-head)
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, test, vi } from 'vitest';
import type { ScreenshotEntry } from '@app/specs/screenshot.spec';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
vi.mock('../ipc', () => ({ ipc: { screenshots: { image: { query: async () => null } } }, actions: {} }));

const { closeScreenshotEditor, openScreenshotEditor } = await import('../screenshot-editor');
const { ScreenshotEditorSheet } = await import('../components/changes/ScreenshotEditor');

test('screenshot-editor-head', async () => {
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  act(() => root.render(createElement(ScreenshotEditorSheet)));
  await act(async () => void openScreenshotEditor({ id: 'shot-1', width: 800, height: 600, kind: 'viewport', takenAt: '2026-12-22T10:00:00.000Z' } as unknown as ScreenshotEntry));
  const names = (selector: string) => [...host.querySelectorAll<HTMLElement>(`${selector} button`)].map((button) => button.getAttribute('aria-label') ?? button.textContent);
  expect(names('header')).toEqual(['Save as a copy', 'Close']);
  const tools = [...host.querySelectorAll<HTMLButtonElement>('[role="toolbar"] button')];
  expect(tools.slice(-2).map((button) => [button.getAttribute('aria-label'), button.disabled])).toEqual([['Undo', true], ['Redo', true]]);
  // One line: the hint while there is nothing to say, in the row of the live region.
  const status = host.querySelector<HTMLElement>('header [role="status"]')!;
  expect(status.textContent).toBe('');
  expect(status.parentElement!.textContent).toBe('Saves a new screenshot; the original stays as it is.');
  act(() => host.querySelector<HTMLButtonElement>('[data-testid="screenshot-editor-close"]')!.click());
  expect(host.querySelector('[data-testid="screenshot-editor"]')).toBeNull();
  closeScreenshotEditor();
  act(() => root.unmount());
  host.remove();
});
