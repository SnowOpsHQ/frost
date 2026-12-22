// @vitest-environment jsdom
// Acceptance: specs/brand.feature.md
import { act, createElement, type ReactElement } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, test, vi } from 'vitest';
import appIcon from '../../../assets/icons/icon.png';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('../ipc', () => ({
  ipc: { help: { whatsNew: { query: async () => null } } },
  actions: { jumpBackIn: async () => ({ mostVisited: [], recent: [] }) },
}));
vi.mock('../hooks/useUpdate', () => ({
  updateActions: {},
  useUpdateSnapshot: () => ({
    currentVersion: '1.0.0', chromiumVersion: '1', electronVersion: '1', lastCheckedAt: null, status: { kind: 'disabled' },
  }),
}));

const { StartView } = await import('../components/StartView');
const { AboutContent } = await import('../components/AboutView');

test('app-shows-glossy-mark', async () => {
  const icon = async (view: ReactElement) => {
    const host = document.createElement('div');
    const root = createRoot(host);
    await act(async () => root.render(view));
    const images = [...host.querySelectorAll('img')].map((image) => [image.getAttribute('src'), image.getAttribute('alt')]);
    expect(host.querySelector('svg.mark')).toBeNull();
    act(() => root.unmount());
    return images;
  };
  expect(await icon(createElement(StartView, { tabId: 1 }))).toEqual([[appIcon, '']]);
  expect(await icon(createElement(AboutContent))).toEqual([[appIcon, '']]);
});
