// Spec: specs/browser.spec.ts (PopupRenderMenuInputSchema, PopupRenderMenuResultSchema), specs/browser-menu.spec.ts
// Context: the Browser-menu plan's contract commit: the chrome sends only the point, never a tab id or menu content.
import { beforeEach, expect, test, vi } from 'vitest';

const mutate = vi.fn();

vi.mock('@app/ipc-contract/renderer', () => ({
  createIpcClient: () => new Proxy({}, { get: (_root, router) => new Proxy({}, { get: (_r, name) => ({ mutate: (input: unknown) => mutate(router, name, input) }) }) }),
}));

const { actions } = await import('../ipc');

beforeEach(() => {
  mutate.mockReset();
});

test('popup-render-menu-sends-only-the-point', async () => {
  mutate.mockResolvedValue({ custom: true });
  const at = { x: 120, y: 96, tabId: 4, items: ['x'] };
  await expect(actions.popupRenderMenu(at)).resolves.toEqual({ custom: true });
  expect(mutate).toHaveBeenCalledExactlyOnceWith('browser', 'popupRenderMenu', { x: 120, y: 96 });
});

test('popup-render-menu-fails-closed', async () => {
  mutate.mockRejectedValue(new Error('ipc down'));
  await expect(actions.popupRenderMenu({ x: 0, y: 0 })).resolves.toEqual({ custom: false });
});
