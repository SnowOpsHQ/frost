// @vitest-environment jsdom
// Acceptance: specs/surface-parts.feature.md (What the reader opened)
import { act, createElement, Fragment } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { KEPT_LIMIT, SheetKept, useKept } from '../components/seo/SheetSection';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

test('kept-is-bounded', async () => {
  const kept = { chosen: new Map<string, unknown>(), led: new Map<string, unknown>() };
  const set: ((value: boolean) => void)[] = [];
  const One = ({ i }: { readonly i: number }) => {
    const [open, setOpen] = useKept(`row:${i}`, false);
    set[i] = setOpen;
    return createElement('i', { 'data-open': open });
  };
  const open = () => host.querySelectorAll('[data-open="true"]').length;
  const rows = () => act(async () => root.render(createElement(SheetKept.Provider, { value: kept }, createElement(Fragment, null, Array.from({ length: KEPT_LIMIT + 50 }, (_, i) => createElement(One, { key: i, i }))))));
  await rows();
  await act(async () => set[0]!(true));
  await act(async () => set.forEach((open) => open(true)));
  // The first is chosen again last: it is not the oldest.
  await act(async () => set[0]!(true));
  // Nothing closes under the reader; what they come back to is the last of it.
  expect(open()).toBe(KEPT_LIMIT + 50);
  await act(async () => root.render(null));
  await rows();
  expect(open()).toBe(KEPT_LIMIT);
  expect(host.querySelector('[data-open]')!.getAttribute('data-open')).toBe('true');
});
