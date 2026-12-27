// @vitest-environment jsdom
// Acceptance: specs/desktop-performance.feature.md (drawer-live-height, drawer-resize-takeover)
import { act, createElement, Profiler } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, test, vi } from 'vitest';
import { DEVTOOLS_HEIGHT, DEVTOOLS_STORAGE_KEYS } from '@app/specs/devtools.spec';
import { DevtoolsDrawer } from '../components/devtools/DevtoolsDrawer';

vi.mock('../components/devtools/api', () => ({ devtoolsApi: { setOpen: vi.fn() } }));
vi.mock('../ipc', () => ({ ipc: {} }));

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
  document.body.replaceChildren();
});

function mount() {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  let resize: () => void;
  vi.stubGlobal('ResizeObserver', class {
    constructor(measure: () => void) { resize = measure; }
    observe() {}
    disconnect() {}
  });
  const host = document.body.appendChild(document.createElement('div'));
  let height = 800;
  Object.defineProperty(host, 'clientHeight', { get: () => height });
  const root = createRoot(host);
  const render = vi.fn();
  localStorage.setItem(DEVTOOLS_STORAGE_KEYS.open, '1');
  act(() => root.render(createElement(Profiler, { id: 'drawer', onRender: render },
    createElement(DevtoolsDrawer, { state: null, tab: undefined, audit: null, agentOpen: false, onOpenPanel: vi.fn() }))));
  render.mockClear();
  const edge = host.querySelector<HTMLElement>('[role=separator]')!;
  const strut = host.querySelector('.devtools-strut')!;
  const write = vi.spyOn(Storage.prototype, 'setItem');
  const pointer = (type: string, y: number, pointerId = 12) => act(() => {
    const event = new MouseEvent(type, { bubbles: true, buttons: type === 'pointerup' ? 0 : 1, clientY: y });
    edge.dispatchEvent(Object.assign(event, { pointerId }));
  });
  const visible = (value: number) => {
    expect(strut.getAttribute('height')).toBe(String(value));
    expect(edge.getAttribute('aria-valuenow')).toBe(String(value));
    expect(Number(edge.getAttribute('aria-valuemax'))).toBeGreaterThanOrEqual(value);
    expect(document.activeElement).toBe(edge);
  };
  return {
    edge, pointer, render, visible, write,
    resize: (next: number) => act(() => { height = next; resize(); }),
    unmount: () => act(() => root.unmount()),
  };
}

test('drawer-live-height updates both attributes without React commits or preference writes per move', () => {
  const { pointer, render, visible, write, unmount } = mount();
  try {
    const start = DEVTOOLS_HEIGHT.default;
    pointer('pointerdown', 400);
    pointer('pointermove', 300, 13);
    visible(start);
    for (const change of [20, 40, 80, 80, 0]) {
      pointer('pointermove', 400 - change);
      visible(start + change);
    }
    pointer('pointerup', 400);
    expect(write).not.toHaveBeenCalled();
    expect(render).not.toHaveBeenCalled();
    pointer('pointerdown', 400);
    pointer('pointermove', 340);
    visible(start + 60);
    expect(write).not.toHaveBeenCalled();
    pointer('pointerup', 340);
    pointer('lostpointercapture', 340);
    expect(write).toHaveBeenCalledExactlyOnceWith(DEVTOOLS_STORAGE_KEYS.height, String(start + 60));
    visible(start + 60);
  } finally {
    unmount();
  }
});

// specs/desktop-performance.feature.md — drawer-resize-in-sequence
test('drawer-resize-in-sequence starts the next drag and key at the announced height', () => {
  const { pointer, edge, visible, unmount } = mount();
  const start = DEVTOOLS_HEIGHT.default;
  try {
    // Stay in one batch. The window listener may end a drag without
    // giving React a chance to commit before the next pointer arrives.
    act(() => {
      pointer('pointerdown', 200);
      pointer('pointermove', 182);
      document.body.dispatchEvent(Object.assign(new MouseEvent('pointerup', { bubbles: true }), { pointerId: 12 }));
      visible(start + 18);
      pointer('pointerdown', 200, 13);
      pointer('pointermove', 180, 13);
      pointer('pointerup', 180, 13);
      visible(start + 38);
      pointer('pointerdown', 200, 14);
      pointer('pointerup', 200, 14);
      visible(start + 38);
      edge.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, cancelable: true }));
      visible(start + 38 + DEVTOOLS_HEIGHT.keyboardStep);
      pointer('pointerdown', 200, 15);
      pointer('pointermove', 190, 15);
      pointer('pointerup', 190, 15);
    });
    const end = start + 48 + DEVTOOLS_HEIGHT.keyboardStep;
    visible(end);
    expect(localStorage.getItem(DEVTOOLS_STORAGE_KEYS.height)).toBe(String(end));
  } finally {
    unmount();
  }
});

test('drawer-resize-takeover honors the current range on a fallback release', () => {
  const { pointer, resize, edge, visible, write, unmount } = mount();
  try {
    pointer('pointerdown', 400);
    pointer('pointermove', 220);
    visible(DEVTOOLS_HEIGHT.default + 180);
    resize(500);
    const max = Number(edge.getAttribute('aria-valuemax'));
    expect(max).toBeLessThan(DEVTOOLS_HEIGHT.default + 180);
    visible(max);
    expect(write).not.toHaveBeenCalled();
    // No pointer capture in jsdom. The fallback installed on press must
    // see the new column, even though it predates the window resize.
    act(() => { window.dispatchEvent(new Event('blur')); });
    expect(write).toHaveBeenCalledExactlyOnceWith(DEVTOOLS_STORAGE_KEYS.height, String(max));
    resize(800);
    visible(max);
  } finally {
    unmount();
  }
});

test('drawer-resize-takeover continues from the live height with the keyboard', () => {
  const { pointer, edge, visible, write, unmount } = mount();
  try {
    pointer('pointerdown', 400);
    pointer('pointermove', 360);
    act(() => { edge.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true })); });
    const next = DEVTOOLS_HEIGHT.default + 40 - DEVTOOLS_HEIGHT.keyboardStep;
    visible(next);
    pointer('pointermove', 340);
    pointer('pointerup', 340);
    visible(next);
    expect(write).toHaveBeenCalledExactlyOnceWith(DEVTOOLS_STORAGE_KEYS.height, String(next));
  } finally {
    unmount();
  }
});
