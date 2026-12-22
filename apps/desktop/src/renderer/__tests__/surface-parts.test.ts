// @vitest-environment jsdom
// Acceptance: specs/surface-parts.feature.md (Scenarios)
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { PASS_CHECK } from '@app/specs/design-tokens.spec';
import { Chip, ChipGroup } from '../components/Chips';
import { HelpSheetFrame } from '../components/ShortcutsView';
import { StatusMark } from '../components/StatusMark';

let host: HTMLElement;
let root: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

test('chip-group-names-and-counts', () => {
  const choose = vi.fn();
  act(() =>
    root.render(
      createElement(
        ChipGroup,
        { label: 'Show images', children: null },
        createElement(Chip, { key: 'all', pressed: true, count: '1,204', countTestId: 'total' }, 'All'),
        createElement(Chip, { key: 'alt', pressed: false, count: '0', onClick: choose }, 'Missing alt'),
        createElement(Chip, { key: 'large', pressed: false }, 'Large'),
      ),
    ),
  );
  expect(host.querySelector('[role="group"]')!.getAttribute('aria-label')).toBe('Show images');
  const chips = [...host.querySelectorAll('button')];
  expect(chips.map((chip) => chip.textContent)).toEqual(['All1,204', 'Missing alt0', 'Large']);
  expect(chips.map((chip) => chip.getAttribute('aria-pressed'))).toEqual(['true', 'false', 'false']);
  expect(chips.every((chip) => chip.type === 'button')).toBe(true);
  expect(host.querySelector('[data-testid="total"]')!.textContent).toBe('1,204');
  act(() => chips[1]!.click());
  expect(choose).toHaveBeenCalledOnce();
});

test('status-mark-is-decoration', () => {
  for (const status of ['pass', 'error', 'warning', 'info', 'unchecked'] as const) {
    act(() => root.render(createElement(StatusMark, { status })));
    const mark = host.firstElementChild!;
    expect(mark.getAttribute('aria-hidden'), status).toBe('true');
    expect(mark.getAttribute('data-status')).toBe(status);
    expect(mark.querySelectorAll(PASS_CHECK.selector), status).toHaveLength(status === 'pass' ? 1 : 0);
  }
});

test('sheet-header-actions-before-close', () => {
  const show = (actions?: ReturnType<typeof createElement>) =>
    act(() => root.render(createElement(HelpSheetFrame, { testId: 'sheet', title: 'Title', closeLabel: 'Close it', focusSeq: 1, onClose: () => {}, actions, children: 'Body' })));
  const header = () => [...host.querySelector('header')!.children].map((child) => child.textContent || child.getAttribute('aria-label'));
  show();
  expect(header()).toEqual(['Title', 'Close it']);
  show(createElement('button', { type: 'button' }, 'Export'));
  expect(header()).toEqual(['Title', 'Export', 'Close it']);
});
