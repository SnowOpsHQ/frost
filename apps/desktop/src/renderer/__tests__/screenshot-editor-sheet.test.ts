// @vitest-environment jsdom
// Spec: specs/screenshot.spec.ts (ScreenshotEntry: type only)
// Acceptance: specs/screenshot.feature.md (Editing: screenshot-editor-head, screenshot-editor-rounded-preview)
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, test, vi } from 'vitest';
import type { ScreenshotEntry } from '@app/specs/screenshot.spec';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const shots = vi.hoisted(() => ({ image: null as string | null, saveEdit: vi.fn(async (_input: { ops: unknown[] }) => ({ status: 'saved' })) }));
vi.mock('../ipc', () => ({ ipc: { screenshots: { image: { query: async () => shots.image }, saveEdit: { mutate: shots.saveEdit } } }, actions: {} }));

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

test('screenshot-editor-rounded-preview', async () => {
  // main's preview of a 375 x 16384 screenshot (`previewSize`): its width is rounded up, so its sides have two scales.
  const source = { width: 375, height: 16_384 };
  const preview = { width: 92, height: 4_000 };
  shots.image = 'data:image/jpeg;base64,AA==';
  vi.stubGlobal(
    'Image',
    class {
      naturalWidth = preview.width;
      naturalHeight = preview.height;
      onload: (() => void) | null = null;
      set src(_value: string) {
        queueMicrotask(() => this.onload?.());
      }
    },
  );
  const scales: number[][] = [];
  const context = new Proxy({} as Record<string, unknown>, {
    get: (target, key: string) => target[key] ?? ((...args: number[]) => void (key === 'scale' && scales.push(args))),
  });
  const getContext = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => context) as never);
  const toDataURL = vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,iVBORw0KGgo=');
  HTMLCanvasElement.prototype.setPointerCapture ??= () => undefined;
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  act(() => root.render(createElement(ScreenshotEditorSheet)));
  await act(async () => void openScreenshotEditor({ id: 'shot-2', ...source, kind: 'full', takenAt: '2026-12-22T10:00:00.000Z' } as unknown as ScreenshotEntry));
  await act(async () => undefined);
  const q = (testId: string) => host.querySelector<HTMLElement>(`[data-testid="${testId}"]`)!;
  const canvas = q('screenshot-editor-canvas');
  // Drawn 460 px wide (so 20000 px tall) in the stage, which is scrolled near its end.
  const box = { left: 100, top: -17_500, width: 460, height: 20_000 };
  canvas.getBoundingClientRect = () => ({ ...box, x: box.left, y: box.top, right: box.left + box.width, bottom: box.top + box.height, toJSON: () => box }) as DOMRect;
  const at = (type: string, share: { x: number; y: number }) =>
    act(async () => void canvas.dispatchEvent(new MouseEvent(type, { bubbles: true, button: 0, clientX: box.left + share.x * box.width, clientY: box.top + share.y * box.height })));
  act(() => q('screenshot-editor-filled').click());
  await at('pointerdown', { x: 0.2, y: 0.9 });
  await at('pointermove', { x: 0.8, y: 0.95 });
  await at('pointerup', { x: 0.8, y: 0.95 });
  // Drawn where it was pointed at: the preview's own two scales.
  expect(scales.at(-1)).toEqual([preview.width / source.width, preview.height / source.height]);
  await act(async () => q('screenshot-editor-save').click());
  const [op] = shots.saveEdit.mock.lastCall![0].ops as { rect: { x: number; y: number; width: number; height: number } }[];
  // Saved over the same shares of the screenshot, to the pixel.
  const { x, y, width, height } = op!.rect;
  for (const [got, want] of [
    [x, 0.2 * source.width],
    [y, 0.9 * source.height],
    [x + width, 0.8 * source.width],
    [y + height, 0.95 * source.height],
  ] as const)
    expect(Math.abs(got - want)).toBeLessThanOrEqual(1.5);
  act(() => closeScreenshotEditor());
  act(() => root.unmount());
  host.remove();
  getContext.mockRestore();
  toDataURL.mockRestore();
  vi.unstubAllGlobals();
});
