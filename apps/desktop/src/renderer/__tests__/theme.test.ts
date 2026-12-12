// @vitest-environment jsdom
// Spec: specs/margin.feature.md, App Settings
import { afterEach, expect, test, vi } from 'vitest';

afterEach(() => {
  vi.restoreAllMocks();
  vi.resetModules();
  localStorage.clear();
  delete document.documentElement.dataset.theme;
});

test('theme-survives-reload', async () => {
  localStorage.setItem('frost.theme', 'invalid');
  const theme = await import('../theme');
  expect(theme.currentTheme()).toBe('system');
  theme.setTheme('dark');
  vi.resetModules();
  expect((await import('../theme')).currentTheme()).toBe('dark');
  expect(document.documentElement.dataset.theme).toBe('dark');
});

test('theme-follows-system-until-overridden with storage disabled', async () => {
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('Denied'); });
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('Denied'); });
  const theme = await import('../theme');
  expect(theme.currentTheme()).toBe('system');
  theme.setTheme('dark');
  expect(theme.currentTheme()).toBe('dark');
  expect(document.documentElement.dataset.theme).toBe('dark');
});
