// The six ways an answer and its panel can fall out of step (specs/surface-parts.feature.md, An answer is of one
// page). Each search panel answers all of them: a panel's test file gives `panelCases` one test for each.
import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, test } from 'vitest';

export const PANEL_CASES = ['partial-answer', 'failed-answer', 'answer-for-the-page-before', 'answer-after-another-choice', 'navigation-while-waiting', 'focused-control-goes-away'] as const;

export function panelCases(panel: string, cases: Record<(typeof PANEL_CASES)[number], () => Promise<void>>): void {
  describe(`${panel}: an answer and its panel out of step`, () => {
    for (const name of PANEL_CASES) test(`${panel}-${name}`, cases[name]);
  });
}

/** A place on the page to draw a panel in, beside a control the user can go to. */
export function panelHost() {
  const at = {} as { host: HTMLDivElement; elsewhere: HTMLInputElement; root: Root };
  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    at.host = document.body.appendChild(document.createElement('div'));
    at.elsewhere = document.body.appendChild(document.createElement('input'));
    at.root = createRoot(at.host);
  });
  afterEach(() => {
    act(() => at.root.unmount());
    at.host.remove();
    at.elsewhere.remove();
  });
  const all = (selector: string) => [...at.host.querySelectorAll<HTMLElement>(selector)];
  return {
    draw: (element: ReactElement) => act(async () => at.root.render(element)),
    /** Lets what was answered arrive. */
    settle: () => act(async () => new Promise((resolve) => setTimeout(resolve, 5))),
    wait: (ms: number) => act(async () => new Promise((resolve) => setTimeout(resolve, ms))),
    all,
    find: (selector: string) => at.host.querySelector<HTMLElement>(selector),
    one: <T extends HTMLElement = HTMLElement>(id: string) => at.host.querySelector<T>(`[data-testid="${id}"]`),
    text: () => at.host.textContent ?? '',
    /** Presses `el` as a user does: it has the focus, then it is clicked. */
    press: (el: HTMLElement | null | undefined) =>
      act(async () => {
        if (!el) throw new Error('nothing to press');
        el.focus();
        el.click();
        await new Promise((resolve) => setTimeout(resolve, 5));
      }),
    goElsewhere: () => act(async () => at.elsewhere.focus()),
    focused: () => document.activeElement as HTMLElement | null,
    elsewhere: () => at.elsewhere,
  };
}

/** A promise answered later, by the test. */
export function later<T>() {
  let answer!: (value: T) => void;
  let fail!: (reason: unknown) => void;
  const promise = new Promise<T>((resolve, reject) => {
    answer = resolve;
    fail = reject;
  });
  return { promise, answer, fail };
}
