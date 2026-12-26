// @vitest-environment jsdom
// Spec: specs/margin.feature.md, App Settings
import { afterEach, expect, test, vi } from 'vitest';

const setWindowTheme = vi.hoisted(() => vi.fn());
vi.mock('../ipc', () => ({ actions: { setWindowTheme } }));

afterEach(() => {
  setWindowTheme.mockClear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.resetModules();
  localStorage.clear();
  delete document.documentElement.dataset.theme;
});

test('theme-colours-change-together leaves motion alone and skips initial and repeated choices', async () => {
  class Transition {
    constructor(readonly transitionProperty: string) {}
    finish = vi.fn();
  }
  vi.stubGlobal('CSSTransition', Transition);
  const colour = new Transition('background-color');
  const motion = new Transition('transform');
  const getAnimations = vi.fn().mockReturnValueOnce([colour, motion]).mockReturnValue([motion]);
  const original = Object.getOwnPropertyDescriptor(document, 'getAnimations');
  Object.defineProperty(document, 'getAnimations', { configurable: true, value: getAnimations });
  try {
    localStorage.setItem('frost.theme', 'light');
    const theme = await import('../theme');
    theme.setTheme('light');
    expect(getAnimations).not.toHaveBeenCalled();
    theme.setTheme('dark');
    expect(colour.finish).toHaveBeenCalledTimes(1);
    expect(motion.finish).not.toHaveBeenCalled();
    getAnimations.mockClear();
    theme.setTheme('dark');
    expect(getAnimations).not.toHaveBeenCalled();
  } finally {
    if (original) Object.defineProperty(document, 'getAnimations', original);
    else Reflect.deleteProperty(document, 'getAnimations');
  }
});

test('theme-matches-window-controls on initial load and preference changes', async () => {
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (Windows NT 10.0; Win64; x64)');
  localStorage.setItem('frost.theme', 'dark');
  const theme = await import('../theme');
  theme.setTheme('light');
  theme.setTheme('system');
  expect(setWindowTheme.mock.calls).toEqual([['dark'], ['light'], ['system']]);
});

test('theme-survives-reload ignores an invalid stored choice', async () => {
  localStorage.setItem('frost.theme', 'invalid');
  const theme = await import('../theme');
  expect(theme.currentTheme()).toBe('system');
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
