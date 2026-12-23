// @vitest-environment jsdom
// Spec: specs/screenshot.spec.ts (SCREENSHOT_EDIT_RESULT_MESSAGES, SCREENSHOT_EDIT_SAVED_BEFORE_NOTE)
// Acceptance: specs/screenshot.feature.md (Editing)
import { act, createElement } from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { SCREENSHOT_EDIT_RESULT_MESSAGES, SCREENSHOT_EDIT_SAVED_BEFORE_NOTE, type ScreenshotEditResult, type ScreenshotEntry } from '@app/specs/screenshot.spec';
import { panelHost } from './panel-cases';

const main = vi.hoisted(() => ({ answer: (_: { status: string }): void => undefined }));
vi.mock('../ipc', () => ({
  ipc: {
    screenshots: {
      image: { query: () => Promise.resolve('data:image/png;base64,AA==') },
      saveEdit: { mutate: () => new Promise((resolve) => (main.answer = resolve)) },
    },
  },
}));

const { ScreenshotEditorSheet } = await import('../components/changes/ScreenshotEditor');
const { closeScreenshotEditor, openScreenshotEditor } = await import('../screenshot-editor');
const { draw, settle, press, one } = panelHost();
const ENTRY = { id: 'shot-1', pageUrl: 'https://tea.example/', kind: 'visible', width: 400, height: 300, segments: 1, rect: null, editedFrom: null, createdAt: 1 } as unknown as ScreenshotEntry;

/** A picture that loads at once, and a canvas that takes every call. */
beforeEach(() => {
  vi.stubGlobal(
    'Image',
    class {
      naturalWidth = 400;
      naturalHeight = 300;
      onload: (() => void) | null = null;
      set src(_: string) {
        queueMicrotask(() => this.onload?.());
      }
    },
  );
  const context = new Proxy({} as Record<string, unknown>, { get: (target, key) => (key in target ? target[key as string] : () => ({ width: 10 })), set: (target, key, value) => ((target[key as string] = value), true) });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as never);
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,AAAA');
});
afterEach(() => {
  act(() => closeScreenshotEditor());
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const said = () => one('screenshot-editor-status')!.textContent;

test('screenshot-saved-as-it-was', async () => {
  await draw(createElement(ScreenshotEditorSheet));
  await act(async () => void openScreenshotEditor(ENTRY));
  await settle();
  await press(one('screenshot-editor-tool-text'));
  await act(async () => {
    const field = one<HTMLInputElement>('screenshot-editor-text')!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, 'Look');
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
  const place = () => act(async () => void document.querySelector('canvas')!.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0, clientX: 5, clientY: 5 })));
  await place();
  const save = async (meanwhile: () => Promise<void>, status: ScreenshotEditResult) => {
    await press(one('screenshot-editor-save'));
    await meanwhile();
    await act(async () => main.answer({ status }));
    return said();
  };
  expect(await save(async () => undefined, 'saved')).toBe(SCREENSHOT_EDIT_RESULT_MESSAGES.saved);
  // Drawn on, or undone, while it was saved: the copy is of what was there when Save was pressed.
  expect(await save(place, 'saved')).toBe(SCREENSHOT_EDIT_SAVED_BEFORE_NOTE);
  expect(await save(() => press(one('screenshot-editor-undo')), 'saved')).toBe(SCREENSHOT_EDIT_SAVED_BEFORE_NOTE);
  // One that failed says so, whatever was drawn since.
  expect(await save(place, 'store-failed')).toBe(SCREENSHOT_EDIT_RESULT_MESSAGES['store-failed']);
});
