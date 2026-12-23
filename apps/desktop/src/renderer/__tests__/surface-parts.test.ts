// @vitest-environment jsdom
// Acceptance: specs/surface-parts.feature.md (Scenarios)
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { PASS_CHECK } from '@app/specs/design-tokens.spec';
import { Chip, ChipGroup } from '../components/Chips';
import { HelpSheetFrame } from '../components/ShortcutsView';
import { ResultStrip } from '../components/seo/ResultStrip';
import { SheetCard, SheetSection } from '../components/seo/SheetSection';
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

test('sheet-section-row', () => {
  const show = (text: string, status: 'error' | 'warning' | null) =>
    act(() =>
      root.render(
        createElement(SheetCard, null, createElement(SheetSection, { title: 'Images', answer: { text, status }, testId: 'images', children: 'Body' }), createElement(SheetSection, { title: 'Headings', answer: { text: '1 H1', status: null }, open: true, children: 'Outline' })),
      ),
    );
  show('1 of 2 has no alt text', 'warning');
  const [images, headings] = [...host.querySelectorAll('details')];
  expect([images!.open, headings!.open]).toEqual([false, true]);
  expect(images!.dataset.testid).toBe('images');
  expect(images!.querySelector('summary h3')!.textContent).toBe('Images');
  const answer = () => images!.querySelector('.sheet-section-answer')!;
  expect(answer().textContent).toBe('Warning: 1 of 2 has no alt text');
  expect(answer().querySelector('.status-mark')!.getAttribute('data-status')).toBe('warning');
  expect(headings!.querySelector('.sheet-section-answer')!.textContent).toBe('1 H1');
  expect(headings!.querySelector('.status-mark')).toBeNull();
  expect(images!.querySelectorAll('summary svg.sheet-section-chevron')).toHaveLength(1);
  // The reader opened one and closed the other: a new answer (a rescored audit) leaves both.
  images!.open = true;
  headings!.open = false;
  show('2 images, none missing alt text', null);
  expect(answer().textContent).toBe('2 images, none missing alt text');
  expect([images!.open, headings!.open]).toEqual([true, false]);
});

test('result-strip', () => {
  const marks = [
    { id: 'title', name: 'Title', status: 'pass', result: 'passed' },
    { id: 'security', name: 'Security', status: 'error', result: '1 error, 4 notices' },
    { id: 'accessibility', name: 'Accessibility', status: 'unchecked', result: 'Not run' },
  ] as const;
  const pick = vi.fn();
  act(() => root.render(createElement(ResultStrip, { label: 'Check areas', marks, onPick: pick })));
  expect(host.querySelector('[role="toolbar"]')!.getAttribute('aria-label')).toBe('Check areas');
  const buttons = [...host.querySelectorAll('button')];
  expect(buttons.map((button) => button.getAttribute('aria-label'))).toEqual(['Title: passed', 'Security: 1 error, 4 notices', 'Accessibility: Not run']);
  expect(buttons.map((button) => button.title)).toEqual(buttons.map((button) => button.getAttribute('aria-label')));
  const stops = () => buttons.map((button) => button.tabIndex);
  expect(stops()).toEqual([0, -1, -1]);
  const press = (key: string) => act(() => void document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })));
  buttons[0]!.focus();
  for (const [key, at] of [['ArrowRight', 1], ['End', 2], ['ArrowRight', 0], ['ArrowLeft', 2], ['Home', 0]] as const) {
    press(key);
    expect(document.activeElement, key).toBe(buttons[at]);
    expect(stops()[at], key).toBe(0);
    expect(stops().filter((stop) => stop === 0)).toHaveLength(1);
  }
  act(() => buttons[1]!.click());
  expect(pick).toHaveBeenCalledExactlyOnceWith('security');

  act(() => root.render(createElement(ResultStrip, { label: 'AI readiness checks', marks })));
  expect(host.querySelector('button')).toBeNull();
  expect(host.querySelector('[role="img"]')!.getAttribute('aria-label')).toBe('AI readiness checks. Title: passed. Security: 1 error, 4 notices. Accessibility: Not run');
  expect([...host.querySelectorAll('.result-mark')].map((mark) => mark.getAttribute('data-status'))).toEqual(['pass', 'error', 'unchecked']);
});

// Without colour (a reader who cannot tell the hues, or a greyscale print) each status is still its own shape.
test('result-marks-differ-without-colour', () => {
  const style = document.head.appendChild(document.createElement('style'));
  // Every token is the one colour (jsdom resolves no `var()`).
  style.textContent = readFileSync(resolve(import.meta.dirname, '../seo-sheet.css'), 'utf8').replace(/var\(--[\w-]+\)/g, 'red');
  const statuses = ['pass', 'error', 'warning', 'info', 'unchecked'] as const;
  const marks = statuses.map((status) => ({ id: status, name: status, status, result: status }));
  /** The mark's height, and whether it is filled, ringed or dashed: no colour. */
  const shapes = () =>
    [...host.querySelectorAll('.result-mark')].map((mark) => {
      const { height, backgroundColor, borderTopStyle } = getComputedStyle(mark);
      const open = backgroundColor === 'transparent' || backgroundColor === 'rgba(0, 0, 0, 0)';
      return `${height} ${open ? borderTopStyle : 'filled'}`;
    });
  try {
    for (const [where, view] of Object.entries({
      strip: createElement(ResultStrip, { label: 'Check areas', marks, onPick: () => {} }),
      compact: createElement(ResultStrip, { label: 'AI readiness checks', marks }),
      legend: createElement('ul', { className: 'overview-legend' }, ...statuses.map((status) => createElement('li', { key: status }, createElement('span', { className: 'result-mark', 'data-status': status })))),
    })) {
      act(() => root.render(view));
      const found = shapes();
      expect(found, where).toHaveLength(statuses.length);
      expect(new Set(found).size, `${where}: ${found.join(', ')}`).toBe(statuses.length);
      // A pass is a low bar, well under every other mark's height.
      expect(Number.parseFloat(found[0]!), where).toBeLessThanOrEqual(4);
    }
  } finally {
    style.remove();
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
