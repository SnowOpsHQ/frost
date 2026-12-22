// @vitest-environment jsdom
// Focus outlives its control, and only then (`specs/account-settings.feature.md`): hooks/useFocusKept.ts.
import { act, createElement, useRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { useFocusKept } from '../hooks/useFocusKept';

function Sheet({ button, note, disabled = false }: { readonly button: boolean; readonly note?: string; readonly disabled?: boolean }) {
  const root = useRef<HTMLDivElement>(null);
  useFocusKept(root, () => root.current?.querySelector('h2'));
  return createElement('div', { ref: root }, createElement('h2', { tabIndex: -1 }, 'Heading'), button ? createElement('button', { id: 'pause', disabled }, 'Pause') : null, createElement('p', null, note ? createElement('b', null, note) : null));
}

describe('useFocusKept', () => {
  let host: HTMLDivElement;
  let outside: HTMLButtonElement;
  let root: Root;
  const draw = (props: Parameters<typeof Sheet>[0]) => act(async () => root.render(createElement(Sheet, props)));
  const pause = () => host.querySelector<HTMLButtonElement>('#pause')!;
  beforeEach(async () => {
    host = document.createElement('div');
    outside = document.createElement('button');
    document.body.append(host, outside);
    root = createRoot(host);
    await draw({ button: true });
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    outside.remove();
  });

  test('focus-kept-when-its-control-goes', async () => {
    pause().focus();
    await draw({ button: false });
    expect(document.activeElement).toBe(host.querySelector('h2'));
    await draw({ button: true });
    pause().focus();
    await draw({ button: true, disabled: true });
    expect(document.activeElement).toBe(host.querySelector('h2'));
  });

  test('focus-kept-after-a-removal-that-blurs-first', async () => {
    // Chromium sends the blur while the control is still in the document, inside the call that removes it.
    pause().focus();
    const button = pause();
    const remove = button.remove.bind(button);
    await act(async () => {
      button.blur();
      remove();
    });
    expect(document.activeElement).toBe(host.querySelector('h2'));
  });

  test('focus-kept-when-no-event-told-of-it', async () => {
    // A document without the window's focus sends no focus events: the key pressed on the control tells.
    const silence = (event: Event) => event.stopImmediatePropagation();
    window.addEventListener('focusin', silence, true);
    try {
      pause().focus();
      pause().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      await draw({ button: false });
      expect(document.activeElement).toBe(host.querySelector('h2'));
    } finally {
      window.removeEventListener('focusin', silence, true);
    }
  });

  test('focus-left-on-purpose-stays-away', async () => {
    // Moved to a control outside, then nowhere: the control's going, and a later change, ask for nothing.
    pause().focus();
    outside.focus();
    await draw({ button: false });
    outside.blur();
    await draw({ button: false, note: 'changed' });
    expect(document.activeElement).toBe(document.body);
    // Let go by a click on nothing, before the control goes.
    await draw({ button: true });
    pause().focus();
    await act(async () => pause().blur());
    await draw({ button: false });
    expect(document.activeElement).toBe(document.body);
  });
});
