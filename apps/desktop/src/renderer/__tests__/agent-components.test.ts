// @vitest-environment jsdom
// Spec: specs/agent-panel.spec.ts (AGENT_APPROVAL_BUTTONS, AGENT_SET_KEY_MESSAGES), specs/agent-session.spec.ts
// (APPROVAL_ENABLE_DELAY_MS, EXECUTE_JS_APPROVAL_NOTE)
// Acceptance: specs/agent-panel.feature.md (Components: reasoning-select-sends-set-reasoning-effort, reasoning-auto-only-explained), specs/skills.feature.md (composer-skill-picker),
// specs/agent-attach.feature.md (composer-at-menu-attaches-a-tab, composer-at-menu-drops-a-stale-list, composer-at-menu-is-a-group-of-buttons, attachment-chips-render-titles-as-text; specs/agent-panel.spec.ts AGENT_ATTACH_WORDS)
import { act, createElement, createRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { AGENT_ATTACH_MESSAGES, AGENT_ATTACH_WORDS, AGENT_ATTACHMENT_STATE_LABELS } from '@app/specs/agent-panel.spec';
import { AGENT_APPROVAL_BUTTONS, AGENT_APPROVAL_WORDS, AGENT_POLISH_TEST_IDS, AGENT_REASONING_HINT, AGENT_REASONING_LABELS, AGENT_REASONING_UNAVAILABLE, AGENT_SET_KEY_MESSAGES } from '@app/specs/agent-panel.spec';
import { APPROVAL_ENABLE_DELAY_MS, EXECUTE_JS_APPROVAL_NOTE, type AgentActiveChatView } from '@app/specs/agent-session.spec';
import type { FloatingRect } from '@app/specs/floating-view.spec';
import { skillChatNote } from '@app/specs/skills.spec';
import { modelOptionGroups } from '../agent-view';
import { approval, card, jsApproval, setup, SKILLS } from './agent-fixtures';

const calls = vi.hoisted(() => ({
  answerApproval: vi.fn(async (..._args: unknown[]) => 'answered' as const),
  setKey: vi.fn(async (..._args: unknown[]) => 'no-keychain' as const),
  clearKey: vi.fn(async (..._args: unknown[]) => true),
  setModel: vi.fn(async (..._args: unknown[]) => true),
  setReasoningEffort: vi.fn(async (..._args: unknown[]) => true),
  send: vi.fn(async (..._args: unknown[]) => 'started' as const),
  stop: vi.fn(async (..._args: unknown[]) => true),
  attachableTabs: vi.fn(async (..._args: unknown[]) => [
    { tabId: 4, title: '<img src=x onerror="window.__pwned=3">Other page', origin: 'https://other.example' },
    { tabId: 5, title: '', origin: 'https://blank.example' },
  ]),
  attachTab: vi.fn(async (..._args: unknown[]): Promise<string> => 'attached'),
  detachTab: vi.fn(async (..._args: unknown[]) => true),
}));
vi.mock('../agent-actions', () => ({ agentActions: calls }));
// jsdom trusts no event: here the test says whether the browser made them.
const seam = vi.hoisted(() => ({ trusted: true }));
vi.mock('../trusted-event', () => ({ isTrustedEvent: () => seam.trusted }));

const { AgentApprovalCard } = await import('../components/agent/AgentApprovalCard');
const { AgentToolCard } = await import('../components/agent/AgentToolCard');
const { AgentSettings } = await import('../components/agent/AgentSettings');
const { AgentComposer } = await import('../components/agent/AgentComposer');
const menus = await import('../components/agent/AgentMenus');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
const render = (element: ReturnType<typeof createElement>) => act(() => root.render(element));
const byTestId = (id: string) => host.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const click = (el: HTMLElement | null) => act(() => el!.dispatchEvent(new MouseEvent('click', { bubbles: true })));
const flush = () => act(async () => undefined);

beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  for (const fn of Object.values(calls)) fn.mockClear();
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
  seam.trusted = true;
});

/** The page the chat works on, as main compares it. */
const SEEN = { tabId: 3, documentSeq: 1, url: 'https://shop.example.com/tea' };

/** What the panel's one Escape handler calls (agent-panel.test.ts, agent-held-escape-denies-one-request, has the key itself). */
const denyRef: { current: (() => void) | null } = { current: null };
const escape = () => act(() => denyRef.current!());

describe('agent panel components', () => {
  test('tool-output-renders-as-text', () => {
    const markup = '"<img src=x onerror=\\"window.__pwned=1\\"><script>window.__pwned=2</script><b>bold</b>"';
    render(createElement(AgentToolCard, { card: card({ outputPreview: markup, inputPreview: '{"maxChars":"<i>x</i>"}' }) }));
    const output = byTestId('agent-tool-output')!;
    expect(output.tagName).toBe('PRE');
    expect(output.textContent).toBe(markup);
    // No element was made from the text.
    expect(output.children).toHaveLength(0);
    expect(host.querySelector('img, script, b, i')).toBeNull();
    expect((window as { __pwned?: number }).__pwned).toBeUndefined();
    expect(byTestId('agent-tool-status')!.textContent).toBe('Done');
  });

  test('approval-buttons-arm-after-delay', async () => {
    vi.useFakeTimers();
    render(createElement(AgentApprovalCard, { approval: { request: approval(), queued: 1 }, covered: false }));
    const allow = byTestId('agent-allow-once') as HTMLButtonElement;
    const always = byTestId('agent-allow-always') as HTMLButtonElement;
    expect(byTestId('agent-approval-title')!.textContent).toBe(AGENT_APPROVAL_WORDS.openAddressElsewhere);
    expect(byTestId('agent-approval-queued')!.textContent).toBe('1 more waiting');
    expect(always.textContent).toBe(AGENT_APPROVAL_BUTTONS.allowAlways);
    expect(allow.disabled).toBe(true);
    expect(always.disabled).toBe(true);
    // A click before the delay does nothing.
    click(allow);
    expect(calls.answerApproval).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(APPROVAL_ENABLE_DELAY_MS - 1));
    expect(allow.disabled).toBe(true);
    act(() => vi.advanceTimersByTime(1));
    expect(allow.disabled).toBe(false);
    click(allow);
    await flush();
    expect(calls.answerApproval).toHaveBeenCalledExactlyOnceWith('approval-1', 'allow-once');
  });

  test('approval-covered-stays-disarmed', () => {
    vi.useFakeTimers();
    render(createElement(AgentApprovalCard, { approval: { request: approval(), queued: 0 }, covered: true }));
    act(() => vi.advanceTimersByTime(APPROVAL_ENABLE_DELAY_MS * 4));
    expect((byTestId('agent-allow-once') as HTMLButtonElement).disabled).toBe(true);
  });

  test('approval-waits-under-a-permission-request', () => {
    vi.useFakeTimers();
    // This card, and main's view over it or beside it (`BrowserState.floatingAt`).
    const spy = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(() => new DOMRect(500, 300, 300, 200));
    const OVER = { x: 200, y: 100, width: 380, height: 210 };
    try {
      const show = (floatingAt: FloatingRect | null) => render(createElement(AgentApprovalCard, { approval: { request: approval(), queued: 0 }, covered: false, floatingAt }));
      const allow = () => byTestId('agent-allow-once') as HTMLButtonElement;
      const later = (ms: number) => act(() => vi.advanceTimersByTime(ms));
      show(null);
      later(APPROVAL_ENABLE_DELAY_MS);
      expect(allow().disabled).toBe(false);
      // The site's request comes, over this one: even before anything is drawn again, Allow gives nothing.
      show(OVER);
      click(allow());
      expect(calls.answerApproval).not.toHaveBeenCalled();
      later(APPROVAL_ENABLE_DELAY_MS * 4);
      expect(allow().disabled).toBe(true);
      expect((byTestId('agent-deny') as HTMLButtonElement).disabled).toBe(false);
      // It goes: a whole delay from then.
      show(null);
      later(100);
      later(APPROVAL_ENABLE_DELAY_MS - 101);
      expect(allow().disabled).toBe(true);
      later(101);
      expect(allow().disabled).toBe(false);
      // Beside this one (a wide window), or in the same columns and ending above it (a tall one), it changes nothing.
      for (const beside of [{ ...OVER, x: 100 }, { ...OVER, height: 200 }]) {
        show(beside);
        later(200);
        expect(allow().disabled).toBe(false);
      }
    } finally {
      spy.mockRestore();
    }
  });

  test('approval-escape-denies-and-no-always-unless-grantable', async () => {
    render(createElement(AgentApprovalCard, { denyRef, approval: { request: jsApproval('let a = 1;\na + 1'), queued: 0 }, covered: false }));
    expect(byTestId('agent-allow-always')).toBeNull();
    expect(byTestId('agent-approval-code')!.textContent).toBe('let a = 1;\na + 1');
    expect(byTestId('agent-approval-note')!.textContent).toBe(EXECUTE_JS_APPROVAL_NOTE);
    expect(byTestId('agent-approval-title')!.textContent).toBe('Run this JavaScript on https://www.example.com/a?');
    // Deny is live at once; Escape is Deny.
    expect((byTestId('agent-deny') as HTMLButtonElement).disabled).toBe(false);
    escape();
    await flush();
    expect(calls.answerApproval).toHaveBeenCalledExactlyOnceWith('approval-1', 'deny');
  });

  /** jsdom has no layout: where everything stands, and the ResizeObservers, are the test's. */
  function layoutOf(sizes: (el: HTMLElement) => { client?: number; scroll?: number; offset?: number } = () => ({})) {
    const at = { y: 0 };
    const observers: { observed: Set<Element>; run: () => void }[] = [];
    const spies = [
      vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(() => new DOMRect(0, at.y, 100, 40)),
      vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function (this: HTMLElement) { return sizes(this).client ?? 0; }),
      vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockImplementation(function (this: HTMLElement) { return sizes(this).scroll ?? 0; }),
      vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) { return sizes(this).offset ?? 0; }),
    ];
    vi.stubGlobal(
      'ResizeObserver',
      class {
        readonly observed = new Set<Element>();
        constructor(readonly run: () => void) { observers.push(this); }
        observe(el: Element) { this.observed.add(el); }
        unobserve(el: Element) { this.observed.delete(el); }
        disconnect() { this.observed.clear(); }
      },
    );
    return {
      at,
      /** What the browser does when `el` changes size: only an observer of it hears. */
      resized: (el: Element) => act(() => { for (const observer of observers) if (observer.observed.has(el)) observer.run(); }),
      /** The frames after a change: every observer hears of what it caused (and, once made, of what it observes). */
      settle: () => { for (let frame = 0; frame < 2; frame += 1) act(() => { for (const observer of observers) if (observer.observed.size > 0) observer.run(); }); },
      restore: () => { for (const spy of spies) spy.mockRestore(); vi.unstubAllGlobals(); },
    };
  }
  const allowOnce = () => byTestId('agent-allow-once') as HTMLButtonElement;
  const arm = () => act(() => vi.advanceTimersByTime(APPROVAL_ENABLE_DELAY_MS));
  const press = (el: HTMLElement, type: string, init: KeyboardEventInit | MouseEventInit) =>
    act(() => void el.dispatchEvent(type.startsWith('key') ? new KeyboardEvent(type, { bubbles: true, ...init }) : new MouseEvent(type, { bubbles: true, ...init })));

  test('approval-allows-only-where-its-answers-armed', async () => {
    vi.useFakeTimers();
    const layout = layoutOf();
    try {
      const show = (key: string) => {
        render(createElement(AgentApprovalCard, { key, approval: { request: approval(), queued: 0 }, covered: false }));
        layout.settle();
        arm();
        expect(allowOnce().disabled, key).toBe(false);
      };
      const refused = (name: string) => {
        expect(calls.answerApproval, name).not.toHaveBeenCalled();
        expect(allowOnce().disabled, name).toBe(true);
        act(() => vi.advanceTimersByTime(APPROVAL_ENABLE_DELAY_MS - 1));
        expect(allowOnce().disabled, name).toBe(true);
        act(() => vi.advanceTimersByTime(1));
        expect(allowOnce().disabled, name).toBe(false);
      };
      // The answers moved, and nothing has told the card yet: a key, a pointer, and a press begun before the move.
      show('key');
      layout.at.y += 47;
      press(allowOnce(), 'keydown', { key: 'Enter' });
      press(allowOnce(), 'click', { detail: 0 });
      press(allowOnce(), 'keyup', { key: 'Enter' });
      refused('key');
      layout.at.y += 47;
      press(allowOnce(), 'pointerdown', {});
      press(allowOnce(), 'pointerup', {});
      press(allowOnce(), 'click', { detail: 1 });
      refused('pointer');
      press(allowOnce(), 'pointerdown', {});
      layout.at.y += 47;
      press(allowOnce(), 'pointerup', {});
      press(allowOnce(), 'click', { detail: 1 });
      refused('pressed before the move');
      // The same press held until the card has armed again, where it now stands: still the press of before.
      for (const [down, init, detail] of [['pointerdown', {}, 1], ['keydown', { key: ' ' }, 0], ['keydown', { key: 'Enter' }, 0]] as const) {
        press(allowOnce(), down, init);
        act(() => void window.dispatchEvent(new Event('focus')));
        arm();
        if (down === 'keydown') press(allowOnce(), down, { ...init, repeat: true });
        // (Enter clicks while it is down, the others once they are up.)
        const enter = down === 'keydown' && init.key === 'Enter';
        if (!enter) press(allowOnce(), down === 'pointerdown' ? 'pointerup' : 'keyup', init);
        press(allowOnce(), 'click', { detail });
        if (enter) press(allowOnce(), 'keyup', init);
        refused(`held: ${down}`);
      }
      // A pointer's click whose press nobody saw (it began on another card).
      press(allowOnce(), 'click', { detail: 1 });
      refused('no press');
      // The display's scale changed, and every position reads the same.
      vi.stubGlobal('devicePixelRatio', 1.25);
      press(allowOnce(), 'click', { detail: 0 });
      refused('scale');
      // The whole press where the answers armed.
      press(allowOnce(), 'pointerdown', {});
      press(allowOnce(), 'pointerup', {});
      press(allowOnce(), 'click', { detail: 1 });
      await flush();
      expect(calls.answerApproval).toHaveBeenCalledExactlyOnceWith('approval-1', 'allow-once');
      // Deny never waits for any of it.
      calls.answerApproval.mockClear();
      show('deny');
      layout.at.y += 47;
      press(byTestId('agent-deny')!, 'click', { detail: 1 });
      await flush();
      expect(calls.answerApproval).toHaveBeenCalledExactlyOnceWith('approval-1', 'deny');
    } finally {
      layout.restore();
    }
  });

  /** An armed card, its answers' place and the window's the test's. */
  async function withArmedCard(run: (layout: ReturnType<typeof layoutOf>) => Promise<void> | void) {
    vi.useFakeTimers();
    const layout = layoutOf();
    try {
      render(createElement(AgentApprovalCard, { denyRef, approval: { request: approval(), queued: 0 }, covered: false }));
      layout.settle();
      arm();
      expect(allowOnce().disabled).toBe(false);
      await run(layout);
    } finally {
      layout.restore();
    }
  }

  test('approval-takes-no-scripted-click', () =>
    withArmedCard(() => {
      seam.trusted = false;
      press(allowOnce(), 'click', { detail: 0 });
      press(allowOnce(), 'pointerdown', {});
      press(allowOnce(), 'pointerup', {});
      press(allowOnce(), 'click', { detail: 1 });
      press(allowOnce(), 'keydown', { key: 'Enter' });
      press(allowOnce(), 'click', { detail: 0 });
      expect(calls.answerApproval).not.toHaveBeenCalled();
      // Nor does a scripted Space begin a press for a real release.
      press(allowOnce(), 'keydown', { key: ' ' });
      seam.trusted = true;
      press(allowOnce(), 'keyup', { key: ' ' });
      press(allowOnce(), 'click', { detail: 0 });
      expect(calls.answerApproval).not.toHaveBeenCalled();
      arm();
      // And it changes nothing: an assistive technology's activation, trusted with no press before it, answers.
      press(allowOnce(), 'click', { detail: 0 });
      expect(calls.answerApproval).toHaveBeenCalledExactlyOnceWith('approval-1', 'allow-once');
    }));

  test('approval-forgets-a-press-let-go-elsewhere', () =>
    withArmedCard(() => {
      press(allowOnce(), 'pointerdown', {});
      press(byTestId('agent-approval')!, 'pointerup', {});
      // A key held since before focus came to Allow.
      press(byTestId('agent-approval')!, 'keydown', { key: 'Enter' });
      act(() => allowOnce().focus());
      press(allowOnce(), 'keydown', { key: 'Enter', repeat: true });
      press(allowOnce(), 'click', { detail: 0 });
      expect(calls.answerApproval).not.toHaveBeenCalled();
      press(allowOnce(), 'keyup', { key: 'Enter' });
      arm();
      // Down on one Allow button, up on the other.
      press(byTestId('agent-allow-always')!, 'pointerdown', {});
      press(allowOnce(), 'pointerup', {});
      press(allowOnce(), 'click', { detail: 1 });
      expect(calls.answerApproval).not.toHaveBeenCalled();
    }));

  test('approval-disarms-when-the-window-moves', () =>
    withArmedCard(() => {
      vi.stubGlobal('screenX', 40);
      press(allowOnce(), 'click', { detail: 0 });
      expect(calls.answerApproval).not.toHaveBeenCalled();
      expect(allowOnce().disabled).toBe(true);
      arm();
      expect(allowOnce().disabled).toBe(false);
      // Seen too, with no click: no event tells a page that its window moved.
      vi.stubGlobal('screenY', 30);
      act(() => vi.advanceTimersByTime(100));
      expect(allowOnce().disabled).toBe(true);
    }));

  const enter = { key: 'Enter' };
  const space = { key: ' ' };
  const cardEl = () => byTestId('agent-approval')!;
  const taskOver = () => act(() => vi.advanceTimersByTime(0));
  const allowedOnce = (name: string) => expect(calls.answerApproval.mock.calls, name).toEqual([['approval-1', 'allow-once']]);
  const mousePress = () => {
    press(allowOnce(), 'pointerdown', {});
    press(allowOnce(), 'pointerup', {});
    press(allowOnce(), 'click', { detail: 1 });
  };

  test.each(['ctrlKey', 'altKey', 'metaKey'])('approval-refuses-a-repeat-after-a-modified-enter: %s', (modifier) =>
    withArmedCard(() => {
      // Chromium makes no click of the first; the modifier is let go, and the repeat's keydown makes one.
      press(allowOnce(), 'keydown', { ...enter, [modifier]: true });
      taskOver();
      press(allowOnce(), 'keydown', { ...enter, repeat: true });
      press(allowOnce(), 'click', { detail: 0 });
      taskOver();
      expect(calls.answerApproval).not.toHaveBeenCalled();
      expect(allowOnce().disabled).toBe(true);
      // Let go or not, a press of its own answers once they are armed again.
      arm();
      press(allowOnce(), 'keydown', enter);
      press(allowOnce(), 'click', { detail: 0 });
      allowedOnce('a new Enter');
    }));

  test('approval-refuses-an-enter-whose-click-comes-late', () =>
    withArmedCard(() => {
      // Its keydown's task is over: what makes the click says so itself, and it isn't taken for an assistive one.
      press(cardEl(), 'keydown', enter);
      taskOver();
      press(allowOnce(), 'keypress', enter);
      press(allowOnce(), 'click', { detail: 0 });
      expect(calls.answerApproval).not.toHaveBeenCalled();
    }));

  test("approval-refuses-a-press-with-the-mouse's-other-button", () =>
    withArmedCard(() => {
      // The browser tells of a second button by a move, and of no `pointerdown`. A move alone ends nothing.
      const chord = (button: number) => {
        press(allowOnce(), 'pointerdown', {});
        press(allowOnce(), 'pointermove', { button, buttons: 1 });
        press(allowOnce(), 'pointerup', {});
        press(allowOnce(), 'click', { detail: 1 });
      };
      chord(2);
      refused('the right button in it');
      chord(-1);
      allowedOnce('moved within it');
    }));

  /** What was down, or lost, before a press that is whole by itself: none of it matters. */
  const BEFORE: [string, () => void][] = [
    ['a mouse button held since the last request', () => press(allowOnce(), 'pointermove', { buttons: 1 })],
    ['a key held on the card', () => press(cardEl(), 'keydown', space)],
    ['a key that goes on repeating', () => (press(cardEl(), 'keydown', { key: 'a' }), press(cardEl(), 'keydown', { key: 'a', repeat: true }))],
    ['a finger that scrolls', () => (press(cardEl(), 'pointerdown', {}), press(cardEl(), 'pointercancel', {}), press(cardEl(), 'lostpointercapture', {}))],
    ['the other Enter', () => (press(cardEl(), 'keydown', enter), taskOver())],
    ['a finger whose release was lost', () => press(cardEl(), 'pointerdown', {})],
  ];
  test.each(BEFORE)('approval-judges-a-press-by-itself: %s', async (name, before) => {
    for (const whole of [
      mousePress,
      () => press(allowOnce(), 'click', { detail: 0 }),
      () => (press(allowOnce(), 'keydown', enter), press(allowOnce(), 'click', { detail: 0 })),
      () => (press(allowOnce(), 'keydown', space), press(allowOnce(), 'keydown', { key: 'a' }), press(allowOnce(), 'keyup', { key: 'a' }), press(allowOnce(), 'keyup', space), press(allowOnce(), 'click', { detail: 0 })),
    ]) {
      calls.answerApproval.mockClear();
      render(createElement('div'));
      await withArmedCard(() => {
        before();
        whole();
        allowedOnce(name);
      });
    }
  });

  test('approval-scripted-focus-only-delays', () =>
    withArmedCard(() => {
      const scripted = () => {
        act(() => void window.dispatchEvent(new Event('focus')));
        arm();
      };
      // It keeps no press good, and makes none good, whenever it comes.
      press(allowOnce(), 'pointerdown', {});
      scripted();
      press(allowOnce(), 'pointerup', {});
      press(allowOnce(), 'click', { detail: 1 });
      refused('during a press');
      press(allowOnce(), 'keydown', space);
      scripted();
      press(allowOnce(), 'keydown', { ...space, repeat: true });
      press(allowOnce(), 'keyup', space);
      press(allowOnce(), 'click', { detail: 0 });
      refused('during Space');
      scripted();
      mousePress();
      allowedOnce('a press after it');
    }));

  const refused = (name: string) => {
    expect(calls.answerApproval, name).not.toHaveBeenCalled();
    arm();
    expect(allowOnce().disabled, name).toBe(false);
  };

  test('approval-gone-hears-nothing', () => {
    vi.useFakeTimers();
    const failures: unknown[] = [];
    const onError = (event: ErrorEvent) => {
      event.preventDefault();
      failures.push(event.error);
    };
    window.addEventListener('error', onError);
    try {
      // What Chromium does when the element with focus is removed: `focusout`, in the middle of React's removal.
      const leaving = (el: HTMLElement | null) => {
        if (el === null) window.dispatchEvent(new FocusEvent('focusout'));
      };
      render(createElement('div', null, createElement(AgentApprovalCard, { approval: { request: approval(), queued: 0 }, covered: false }), createElement('i', { ref: leaving })));
      // Space let go just before it goes: what waits for its click is left behind.
      press(allowOnce(), 'keyup', { key: ' ', code: 'Space' });
      render(createElement('div'));
      expect(byTestId('agent-approval')).toBeNull();
      expect(() => vi.runAllTimers()).not.toThrow();
      expect(failures).toEqual([]);
    } finally {
      window.removeEventListener('error', onError);
    }
  });

  test('approval-denies-in-every-state', async () => {
    const states: [string, (layout: ReturnType<typeof layoutOf>) => void][] = [
      ['armed', () => undefined],
      ['disarmed', () => act(() => void window.dispatchEvent(new Event('focus')))],
      ['a pointer down on Allow', () => press(allowOnce(), 'pointerdown', {})],
      ['Space down on Allow', () => press(allowOnce(), 'keydown', { key: ' ' })],
      ['moved', (layout) => (layout.at.y += 47)],
      ['Allow in flight', () => press(allowOnce(), 'click', { detail: 0 })],
    ];
    for (const [name, enter] of states)
      for (const how of ['Deny', 'Escape'] as const) {
        calls.answerApproval.mockClear();
        // (Never answers: it stays in flight.)
        calls.answerApproval.mockImplementationOnce(() => new Promise(() => undefined));
        render(createElement('div'));
        await withArmedCard((layout) => {
          enter(layout);
          if (how === 'Deny') press(byTestId('agent-deny')!, 'click', { detail: 1 });
          else escape();
          expect(calls.answerApproval.mock.calls.filter(([, decision]) => decision === 'deny'), `${name}: ${how}`).toEqual([['approval-1', 'deny']]);
          // The press going on ends on Allow: denied already.
          const before = calls.answerApproval.mock.calls.length;
          press(allowOnce(), 'pointerup', {});
          press(allowOnce(), 'keyup', { key: ' ' });
          press(allowOnce(), 'click', { detail: 1 });
          press(allowOnce(), 'click', { detail: 0 });
          expect(calls.answerApproval, `${name}: ${how}, then Allow`).toHaveBeenCalledTimes(before);
        });
        vi.useRealTimers();
      }
  });

  test('approval-disarms-when-a-neighbour-moves-it', () => {
    vi.useFakeTimers();
    const layout = layoutOf();
    try {
      render(createElement('div', null, createElement(AgentApprovalCard, { approval: { request: approval(), queued: 0 }, covered: false }), createElement('footer')));
      layout.settle();
      arm();
      expect(allowOnce().disabled).toBe(false);
      // The message box under it goes (Agent settings opened): the card moves, neither it nor a box around it changes size.
      layout.at.y += 90;
      layout.resized(host.querySelector('footer')!);
      expect(allowOnce().disabled).toBe(true);
      // Moved while the delay runs, unheard: the whole delay again from there.
      layout.at.y += 90;
      arm();
      expect(allowOnce().disabled).toBe(true);
      arm();
      expect(allowOnce().disabled).toBe(false);
      // A neighbour that changes size and moves nothing changes nothing.
      layout.resized(host.querySelector('footer')!);
      expect(allowOnce().disabled).toBe(false);
    } finally {
      layout.restore();
    }
  });

  test('approval-disarmed-keeps-focus-in-the-card', async () => {
    vi.useFakeTimers();
    render(createElement(AgentApprovalCard, { denyRef, approval: { request: approval(), queued: 0 }, covered: false }));
    const cardEl = byTestId('agent-approval')!;
    for (const id of ['agent-allow-once', 'agent-allow-always']) {
      arm();
      act(() => byTestId(id)!.focus());
      act(() => void window.dispatchEvent(new Event('focus')));
      expect(document.activeElement, id).toBe(cardEl);
    }
    // A page that keeps moving it, sooner than the delay: never live, focus taken once and then left alone.
    arm();
    act(() => allowOnce().focus());
    const taken = vi.spyOn(cardEl, 'focus');
    for (let move = 0; move < 10; move += 1) {
      act(() => void window.dispatchEvent(new Event('focus')));
      if (move === 0) act(() => byTestId('agent-deny')!.focus());
      act(() => vi.advanceTimersByTime(APPROVAL_ENABLE_DELAY_MS - 1));
      expect(allowOnce().disabled).toBe(true);
      expect(document.activeElement).toBe(byTestId('agent-deny'));
    }
    expect(taken).toHaveBeenCalledOnce();
    // Only from an Allow button: focus anywhere else stays.
    arm();
    act(() => byTestId('agent-deny')!.focus());
    act(() => void window.dispatchEvent(new Event('focus')));
    expect(document.activeElement).toBe(byTestId('agent-deny'));
    act(() => cardEl.focus());
    expect(document.activeElement).toBe(cardEl);
    escape();
    await flush();
    expect(calls.answerApproval).toHaveBeenCalledExactlyOnceWith('approval-1', 'deny');
  });

  test('approval-needs-room-to-read', async () => {
    vi.useFakeTimers();
    const room = { panel: 164, card: 60 };
    const layout = layoutOf((el) => {
      if (el.dataset.testid === 'agent-approval') return { client: room.card, scroll: 400 };
      if (el.classList.contains('agent-approval-answers')) return { offset: 48 };
      return el.tagName === 'MAIN' ? { client: room.panel } : {};
    });
    const reason = () => byTestId(AGENT_POLISH_TEST_IDS.noRoom);
    try {
      render(createElement('main', null, createElement(AgentApprovalCard, { denyRef, approval: { request: approval(), queued: 0 }, covered: false }), createElement('footer')));
      const cardEl = byTestId('agent-approval')!;
      const gives = () => cardEl.dataset.givesWay ?? '';
      expect(gives()).toBe('notice usage foot');
      layout.settle();
      arm();
      arm();
      expect(allowOnce().disabled).toBe(true);
      expect((byTestId('agent-allow-always') as HTMLButtonElement).disabled).toBe(true);
      expect(reason()!.textContent).toBe(AGENT_APPROVAL_WORDS.noRoom);
      expect((byTestId('agent-deny') as HTMLButtonElement).disabled).toBe(false);
      // Room again: the reason goes, and the whole delay starts from there.
      Object.assign(room, { panel: 300, card: 200 });
      layout.settle();
      expect(gives()).toBe('notice usage');
      expect(reason()).toBeNull();
      act(() => vi.advanceTimersByTime(APPROVAL_ENABLE_DELAY_MS - 1));
      expect(allowOnce().disabled).toBe(true);
      act(() => vi.advanceTimersByTime(1));
      expect(allowOnce().disabled).toBe(false);
      // Gone again, and nothing has told the card yet: the press reads it.
      room.card = 60;
      press(allowOnce(), 'click', { detail: 0 });
      expect(calls.answerApproval).not.toHaveBeenCalled();
      Object.assign(room, { panel: 500, card: 200 });
      layout.settle();
      expect(gives()).toBe('notice');
      room.panel = 700;
      layout.settle();
      expect(gives()).toBe('');
      // No room, and Escape still denies.
      room.card = 60;
      layout.settle();
      escape();
      await flush();
      expect(calls.answerApproval).toHaveBeenCalledExactlyOnceWith('approval-1', 'deny');
    } finally {
      layout.restore();
    }
  });

  test('approval-code-hint-and-destination', () => {
    // jsdom has no layout: the code block reports a box shorter than its content.
    const heights = vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockImplementation(function (this: HTMLElement) {
      return this.tagName === 'PRE' ? 900 : 0;
    });
    const client = vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function (this: HTMLElement) {
      return this.tagName === 'PRE' ? 260 : 0;
    });
    try {
      render(createElement(AgentApprovalCard, { approval: { request: jsApproval('a;\n'.repeat(80)), queued: 0 }, covered: false }));
      expect(byTestId('agent-approval-code-more')!.textContent).toMatch(/scroll/i);
      expect(byTestId('agent-approval-destination')).toBeNull();
    } finally {
      heights.mockRestore();
      client.mockRestore();
    }
    render(createElement(AgentApprovalCard, { key: 'nav', approval: { request: approval(), queued: 0 }, covered: false, context: { activeChatId: 'other', chats: [{ id: approval().chatId, title: 'Shop audit', tabId: 1 }], tab: { id: 1, url: 'https://www.example.com/a' } } }));
    expect(byTestId('agent-approval-destination')!.textContent).toBe('https://next.example.com/b');
    expect(byTestId('agent-approval-destination')!.tagName).toBe('BDI');
    expect(byTestId('agent-approval-chat')!.textContent).toContain('Shop audit');
    expect(byTestId('agent-approval-code-more')).toBeNull();
    // The site emphasised, then its parts one per row; the page the tab shows is still named.
    expect(byTestId('agent-approval-destination')!.querySelector('strong')!.textContent).toBe('next.example.com');
    expect(byTestId(AGENT_POLISH_TEST_IDS.site)!.textContent).toBe(`${AGENT_APPROVAL_WORDS.site}next.example.com${AGENT_APPROVAL_WORDS.otherSite}`);
    expect(byTestId(AGENT_POLISH_TEST_IDS.path)!.textContent).toBe('/b');
    // The question and the site stand in the part that never scrolls away; the address and the page's details scroll on their own.
    const head = byTestId('agent-approval')!.querySelector('.agent-approval-head')!;
    expect(head.contains(byTestId('agent-approval-title'))).toBe(true);
    expect(head.contains(byTestId(AGENT_POLISH_TEST_IDS.site))).toBe(true);
    for (const id of ['agent-approval-destination', 'agent-approval-page']) {
      const area = byTestId(id)!.closest<HTMLElement>('[role="group"]')!;
      expect(head.contains(area)).toBe(false);
      expect(area.tabIndex).toBe(0);
      expect(area.getAttribute('aria-label')).toBeTruthy();
    }
    expect(byTestId(AGENT_POLISH_TEST_IDS.data)!.textContent).toBe(AGENT_APPROVAL_WORDS.noData);
    expect(byTestId('agent-approval-page')!.textContent).toBe('https://www.example.com/a');
    // The exact input is one press away, whole.
    const exact = byTestId(AGENT_POLISH_TEST_IDS.exactInput) as HTMLDetailsElement;
    expect(exact.open).toBe(false);
    expect(exact.querySelector('summary')!.textContent).toBe(AGENT_APPROVAL_WORDS.exactInput);
    expect(exact.querySelector('[data-testid="agent-approval-input"]')!.textContent).toBe(approval().input);
    // Deny stands first, both answers draw alike, and focus is on the card: Enter answers nothing.
    const buttons = [...byTestId('agent-approval')!.querySelectorAll('button')].map((button) => button.dataset['testid']);
    expect(buttons).toEqual(['agent-deny', 'agent-allow-once', 'agent-allow-always']);
    expect(byTestId('agent-allow-once')!.className).toBe(byTestId('agent-deny')!.className);
    expect(document.activeElement).toBe(byTestId('agent-approval'));
    // What the page or the model can change stands above the answers: nothing under them can push them.
    render(createElement(AgentApprovalCard, { key: 'same', approval: { request: approval({ input: '{"url":"https://例え.jp/b"}' }), queued: 2 }, covered: false, context: { activeChatId: null, chats: [{ id: approval().chatId, title: 'Shop', tabId: 1 }], tab: { id: 1, url: 'https://例え.jp/a' } } }));
    expect(byTestId('agent-approval')!.lastElementChild!.contains(byTestId('agent-allow-once'))).toBe(true);
    expect(byTestId('agent-approval-queued')!.textContent).toBe('2 more waiting');
    // The same site is still named, as the browser reads it.
    expect(byTestId(AGENT_POLISH_TEST_IDS.site)!.textContent).toBe(`${AGENT_APPROVAL_WORDS.site}xn--r8jz45g.jp${AGENT_APPROVAL_WORDS.sameSite}`);
    // An input with more than the address stays in the open.
    render(createElement(AgentApprovalCard, { key: 'more', approval: { request: approval({ input: '{"url":"https://next.example.com/b","wait":true}' }), queued: 0 }, covered: false }));
    expect(byTestId(AGENT_POLISH_TEST_IDS.exactInput)).toBeNull();
    expect(byTestId('agent-approval-input')!.textContent).toBe('{"url":"https://next.example.com/b","wait":true}');
  });

  test('settings-key-field-never-keeps-the-key', async () => {
    const settingsPage = (page: 'keys' | 'process' | 'route') => createElement(AgentSettings, { page, setup: setup({ protection: 'weak' }), grantsCount: 0, readToolsAllowed: true, chatRetention: '30d', onOpen: () => undefined });
    const secret = 'sk-test-0123456789abcdef';
    render(settingsPage('keys'));
    const field = host.querySelector<HTMLInputElement>('[data-slot="gateway"] [data-testid="agent-key-input"]')!;
    expect(field.type).toBe('password');
    expect(field.autocomplete).toBe('off');
    field.value = secret;
    click(host.querySelector('[data-slot="gateway"] [data-testid="agent-key-save"]'));
    await flush();
    expect(calls.setKey).toHaveBeenCalledExactlyOnceWith('gateway', secret);
    expect(field.value).toBe('');
    expect(host.querySelector('[data-slot="gateway"] [data-testid="agent-key-message"]')!.textContent).toBe(AGENT_SET_KEY_MESSAGES['no-keychain']);
    expect(host.innerHTML).not.toContain(secret);
    expect(byTestId('agent-protection')!.textContent).toBe("No system keychain is available, so frost can't store a key here");
    render(settingsPage('process'));
    expect(byTestId('agent-isolation')!.textContent).toBe('Agent process: network functions removed. File sandbox: not in effect');
    // The model list is exactly the route's.
    render(settingsPage('route'));
    expect(host.innerHTML).not.toContain(secret);
    const models = [...host.querySelectorAll<HTMLOptionElement>('[data-testid="agent-model"] option')].map((o) => o.value);
    expect(models).toEqual(setup().allowedModels);
    // Grouped by provider (Phase 8 Task 7, model-options-grouped-by-provider).
    const groups = [...host.querySelectorAll<HTMLOptGroupElement>('[data-testid="agent-model"] optgroup')].map((group) => [group.label, [...group.querySelectorAll('option')].map((option) => option.value)]);
    expect(groups).toEqual(modelOptionGroups(setup()).map((group) => [group.label, group.options.map((option) => option.value)]));
  });

  test('reasoning-select-sends-set-reasoning-effort', async () => {
    const props = (changes: Parameters<typeof setup>[0]) => ({ page: 'route' as const, setup: setup(changes), grantsCount: 0, readToolsAllowed: true, chatRetention: '30d' as const, onOpen: () => undefined });
    render(createElement(AgentSettings, props({ modelId: 'openai/gpt-5', reasoning: { effort: 'auto', levels: ['auto', 'off', 'low', 'medium', 'high'] } })));
    const select = byTestId('agent-reasoning') as HTMLSelectElement;
    // Under the Model select, named by a label, with the cost hint.
    expect(host.querySelector<HTMLLabelElement>('label[for="agent-reasoning"]')!.control).toBe(select);
    expect(byTestId('agent-model')!.compareDocumentPosition(select) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(byTestId('agent-reasoning-hint')!.textContent).toBe(AGENT_REASONING_HINT);
    expect([...select.options].map((option) => [option.value, option.textContent])).toEqual([
      ['auto', AGENT_REASONING_LABELS.auto],
      ['off', 'Minimal'],
      ['low', 'Low'],
      ['medium', 'Medium'],
      ['high', 'High'],
    ]);
    expect(select.value).toBe('auto');
    expect(select.disabled).toBe(false);
    expect(byTestId('agent-reasoning-unavailable')).toBeNull();
    // Choosing a level sends that level and nothing else; the select keeps main's level until state changes.
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(select, 'off');
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await flush();
    expect(calls.setReasoningEffort).toHaveBeenCalledExactlyOnceWith('off');
    expect(calls.setModel).not.toHaveBeenCalled();
    expect(host.textContent).not.toContain('That choice could not be saved.');
    expect((byTestId('agent-reasoning') as HTMLSelectElement).value).toBe('auto');
    // Main refusing the level is said.
    calls.setReasoningEffort.mockResolvedValueOnce(false);
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(select, 'high');
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await flush();
    expect(calls.setReasoningEffort).toHaveBeenLastCalledWith('high');
    expect(host.textContent).toContain('That choice could not be saved.');
    // Switching the model changes the offered levels at once; a stored level the model lacks reads Auto.
    render(createElement(AgentSettings, props({ modelId: 'anthropic/claude-sonnet-5-5', reasoning: { effort: 'auto', levels: ['auto', 'low', 'medium', 'high'] } })));
    expect([...(byTestId('agent-reasoning') as HTMLSelectElement).options].map((option) => option.value)).toEqual(['auto', 'low', 'medium', 'high']);
    expect((byTestId('agent-reasoning') as HTMLSelectElement).value).toBe('auto');
    render(createElement(AgentSettings, props({ modelId: 'anthropic/claude-sonnet-5-5', reasoning: { effort: 'medium', levels: ['auto', 'low', 'medium', 'high'] } })));
    expect((byTestId('agent-reasoning') as HTMLSelectElement).value).toBe('medium');
  });

  test('reasoning-auto-only-explained', () => {
    const props = { page: 'route' as const, grantsCount: 0, readToolsAllowed: true, chatRetention: '30d' as const, onOpen: () => undefined };
    render(createElement(AgentSettings, { ...props, setup: setup({ modelId: 'spacexai/grok-4.7', reasoning: { effort: 'auto', levels: ['auto'] } }) }));
    const select = byTestId('agent-reasoning') as HTMLSelectElement;
    expect(select.disabled).toBe(true);
    expect(select.value).toBe('auto');
    expect([...select.options].map((option) => option.value)).toEqual(['auto']);
    expect(byTestId('agent-reasoning-unavailable')!.textContent).toBe(AGENT_REASONING_UNAVAILABLE);
    // The reason is tied to the select for assistive tech.
    expect(select.getAttribute('aria-describedby')!.split(' ')).toContain(byTestId('agent-reasoning-unavailable')!.id);
    expect(byTestId('agent-reasoning-hint')!.textContent).toBe(AGENT_REASONING_HINT);
    expect(calls.setReasoningEffort).not.toHaveBeenCalled();
  });

  test('composer-enter-sends-shift-enter-does-not', async () => {
    const inputRef = createRef<HTMLTextAreaElement>();
    render(createElement(AgentComposer, { menus, chatId: null, running: false, stopChatId: null, inputRef }));
    const field = byTestId('agent-input') as HTMLTextAreaElement;
    const type = (value: string) =>
      act(() => {
        const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
        setter.call(field, value);
        field.dispatchEvent(new Event('input', { bubbles: true }));
      });
    type('Audit this page');
    act(() => field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', shiftKey: true, bubbles: true })));
    expect(calls.send).not.toHaveBeenCalled();
    act(() => field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })));
    await flush();
    expect(calls.send).toHaveBeenCalledExactlyOnceWith(null, 'Audit this page');
    expect(field.value).toBe('');
    // Running: the field is disabled and Stop replaces Send.
    render(createElement(AgentComposer, { menus, chatId: 'c', running: true, stopChatId: 'c', inputRef }));
    expect((byTestId('agent-input') as HTMLTextAreaElement).disabled).toBe(true);
    expect(byTestId('agent-send')).toBeNull();
    click(byTestId('agent-stop'));
    await flush();
    expect(calls.stop).toHaveBeenCalledExactlyOnceWith('c');
  });

  // A chat's unsent message never shows, or goes, in another chat.
  test('composer-keeps-a-draft-per-chat', async () => {
    const inputRef = createRef<HTMLTextAreaElement>();
    const show = (chatId: string | null) => render(createElement(AgentComposer, { menus, chatId, running: false, stopChatId: null, inputRef, skills: SKILLS, skillPage: SEEN }));
    const field = () => byTestId('agent-input') as HTMLTextAreaElement;
    const type = (value: string) =>
      act(() => {
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(field(), value);
        field().dispatchEvent(new Event('input', { bubbles: true }));
      });
    const enter = () => act(() => field().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })));
    show('a');
    type('for A');
    show('b');
    expect(field().value).toBe('');
    enter();
    expect(calls.send).not.toHaveBeenCalled();
    type('for B');
    show(null);
    expect(field().value).toBe('');
    type('for a new chat');
    show('a');
    expect(field().value).toBe('for A');
    // A picked skill stays with its chat too.
    await pickSkill('audit-this-page');
    expect(byTestId('agent-composer')!.dataset['mode']).toBe('skill');
    show('b');
    expect(byTestId('agent-composer')!.dataset['mode']).toBe('message');
    expect(field().value).toBe('for B');
    show('a');
    expect(byTestId('agent-composer')!.dataset['mode']).toBe('skill');
    // Sent from the new chat, answered once the chat it became is on screen: that draft goes, no other.
    show(null);
    let answer: (result: 'started') => void = () => undefined;
    calls.send.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    enter();
    expect(calls.send).toHaveBeenCalledExactlyOnceWith(null, 'for a new chat');
    show('b');
    await act(async () => answer('started'));
    expect(field().value).toBe('for B');
    show(null);
    expect(field().value).toBe('');
    // Refused: the message stays where it was typed.
    show('b');
    calls.send.mockResolvedValueOnce('busy' as never);
    enter();
    await flush();
    expect(field().value).toBe('for B');
  });

  // The Skill menu is a popover (Decision 9): it portals to the document's body.
  const openSkillMenu = async () => {
    click(byTestId('agent-skill-picker'));
    await flush();
  };
  const skillChoices = () => [...document.querySelectorAll<HTMLElement>('[data-testid="agent-skill-option"]')].map((option) => option.dataset['skill']);
  const pickSkill = async (id: string) => {
    await openSkillMenu();
    click([...document.querySelectorAll<HTMLElement>('[data-testid="agent-skill-option"]')].find((option) => option.dataset['skill'] === id)!);
    await flush();
  };

  test('skill-picker-lists-enabled-only-and-searches', async () => {
    const inputRef = createRef<HTMLTextAreaElement>();
    const skills = [SKILLS[0]!, { ...SKILLS[1]!, enabled: false }, SKILLS[2]!];
    render(createElement(AgentComposer, { menus, chatId: 'c', running: false, stopChatId: null, inputRef, skills }));
    // The switched-off skill is not offered.
    await openSkillMenu();
    expect(skillChoices()).toEqual(['', 'audit-this-page', 'plain-skill']);
    const search = document.querySelector<HTMLInputElement>('[data-testid="agent-skill-search"]')!;
    expect(search.placeholder).toBe('Search skills');
    // A skill picked, then switched off in the library: the composer falls back to a typed message.
    click([...document.querySelectorAll<HTMLElement>('[data-testid="agent-skill-option"]')].find((option) => option.dataset['skill'] === 'audit-this-page')!);
    await flush();
    expect(byTestId('agent-skill-description')).not.toBeNull();
    render(createElement(AgentComposer, { menus, chatId: 'c', running: false, stopChatId: null, inputRef, skills: [{ ...SKILLS[0]!, enabled: false }, SKILLS[2]!] }));
    expect(byTestId('agent-skill-description')).toBeNull();
    expect(byTestId('agent-input')).not.toBeNull();
    await openSkillMenu();
    expect(skillChoices()).toEqual(['', 'plain-skill']);
    // Every skill switched off: no Skill menu.
    render(createElement(AgentComposer, { menus, chatId: 'c', running: false, stopChatId: null, inputRef, skills: SKILLS.map((skill) => ({ ...skill, enabled: false })) }));
    await flush();
    expect(byTestId('agent-skill-picker')).toBeNull();
    expect(document.querySelector('[data-testid="agent-skill-search"]')).toBeNull();
  });

  test('composer-skill-names-its-page', async () => {
    const inputRef = createRef<HTMLTextAreaElement>();
    const A = { tabId: 3, documentSeq: 1, url: 'https://a.example.com/tea?ref=mail' };
    const B = { tabId: 4, documentSeq: 1, url: 'https://b.example.com/' };
    const draw = (skillPage: typeof A | null, skillTab: { elsewhere: boolean; title: string }) =>
      render(createElement(AgentComposer, { menus, chatId: 'c', running: false, stopChatId: null, inputRef, skills: SKILLS, skillPage, skillTab }));
    const target = () => byTestId('agent-skill-target')!.textContent;
    // The chat works on the tab on screen: "this page" is the one the person sees.
    draw(A, { elsewhere: false, title: 'Tea' });
    await pickSkill('audit-this-page');
    expect(target()).toBe('');
    // They switch to another tab: the chat stays on A, and the disclosure names A.
    draw(A, { elsewhere: true, title: 'Tea <b>' });
    expect(target()).toBe('“This page” is another tab: Tea <b>, https://a.example.com/tea?ref=mail.');
    expect(byTestId('agent-skill-target')!.getAttribute('role')).toBe('status');
    // A moves on, then comes on screen: the page isn't the one the skill was picked for, so it is still named.
    draw({ ...A, documentSeq: 2, url: 'https://a.example.com/coffee' }, { elsewhere: false, title: 'Coffee' });
    expect(target()).toBe('The page changed. “This page” is now Coffee, https://a.example.com/coffee.');
    // What is sent is what is named.
    click(byTestId('agent-skill-run'));
    await flush();
    expect(calls.send).toHaveBeenLastCalledWith('c', { page: { ...A, documentSeq: 2, url: 'https://a.example.com/coffee' }, skillId: 'audit-this-page' });
    // Picked anew: that page is where it starts from.
    await pickSkill('audit-this-page');
    expect(target()).toBe('');
    // A new chat follows the tab on screen: the change is named too. Without a title, an empty tab, a closed one.
    draw(B, { elsewhere: false, title: '' });
    expect(target()).toBe('The page changed. “This page” is now https://b.example.com/.');
    draw({ ...B, url: '' }, { elsewhere: true, title: '' });
    expect(target()).toBe('This chat works on another tab, which has no page.');
    draw(null, { elsewhere: true, title: '' });
    expect(target()).toBe('The tab this chat works on is closed.');
  });

  test('composer-skill-names-a-page-that-changed-while-a-request-waited', async () => {
    const inputRef = createRef<HTMLTextAreaElement>();
    const page = { tabId: 3, documentSeq: 1, url: 'https://a.example.com/tea' };
    const draw = (skillPage: typeof page, waiting: boolean) =>
      render(createElement(AgentComposer, { menus, chatId: 'c', running: waiting, waiting, stopChatId: null, inputRef, skills: SKILLS, skillPage, skillTab: { elsewhere: false, title: 'Coffee' } }));
    draw(page, false);
    await pickSkill('audit-this-page');
    // The message box is one line with Stop meanwhile; the skill stays picked, for the page it was picked for.
    draw(page, true);
    expect(byTestId('agent-skill-target')).toBeNull();
    const next = { ...page, documentSeq: 2, url: 'https://a.example.com/coffee' };
    draw(next, true);
    draw(next, false);
    expect(byTestId('agent-skill-target')!.textContent).toBe('The page changed. “This page” is now Coffee, https://a.example.com/coffee.');
  });

  test('composer-skill-picker', async () => {
    const inputRef = createRef<HTMLTextAreaElement>();
    const typeInto = (el: HTMLInputElement, value: string) =>
      act(() => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value);
        el.dispatchEvent(new Event('input', { bubbles: true }));
      });
    // No skills listed: no Skill menu.
    render(createElement(AgentComposer, { menus, chatId: null, running: false, stopChatId: null, inputRef }));
    expect(byTestId('agent-skill-picker')).toBeNull();

    render(createElement(AgentComposer, { menus, chatId: 'c', running: false, stopChatId: null, inputRef, skills: SKILLS, skillPage: SEEN }));
    await openSkillMenu();
    const options = [...document.querySelectorAll<HTMLElement>('[data-testid="agent-skill-option"]')];
    expect(options.map((option) => option.textContent)).toEqual(['Write a message', ...SKILLS.map((skill) => (skill.builtin ? skill.name : `${skill.name} (Your skill)`))]);
    // Grouped under category headings, the user's own skills last.
    const menu = document.querySelector<HTMLElement>('[data-testid="agent-skill-menu"]')!;
    expect(
      [...menu.querySelectorAll<HTMLElement>('[role="group"]')].slice(1).map((group) => [group.getAttribute('aria-label'), [...group.querySelectorAll<HTMLElement>('[data-testid="agent-skill-option"]')].map((option) => option.dataset['skill'])]),
    ).toEqual([
      ['This page', ['audit-this-page']],
      ['Content', ['rewrite-title-meta']],
      ['Your skills', ['plain-skill']],
    ]);
    expect(byTestId('agent-input')).not.toBeNull();
    click(options.find((option) => option.dataset['skill'] === 'rewrite-title-meta')!);
    await flush();
    // The message field gives way to the skill's description and its inputs; Send to Run.
    expect(byTestId('agent-input')).toBeNull();
    expect(byTestId('agent-send')).toBeNull();
    expect(byTestId('agent-skill-description')!.textContent).toBe('Three of each. Sends the address, title and text.');
    // In a chat with something in it, what goes along is said too.
    const chat = (attachments: unknown[]) => ({ id: 'c', tabId: 1, messages: [{}], attachments }) as unknown as AgentActiveChatView;
    for (const attachments of [[], [{ ref: 'tab-1', origin: 'https://blog.example.net', title: 'A post', state: 'ready' }]]) {
      render(createElement(AgentComposer, { menus, chatId: 'c', running: false, stopChatId: null, inputRef, skills: SKILLS, skillPage: SEEN, active: chat(attachments) }));
      expect(byTestId('agent-skill-description')!.textContent).toBe(`Three of each. Sends the address, title and text. ${skillChatNote(chat(attachments))}`);
    }
    render(createElement(AgentComposer, { menus, chatId: 'c', running: false, stopChatId: null, inputRef, skills: SKILLS, skillPage: SEEN }));
    const query = byTestId('agent-skill-input-targetQuery') as HTMLInputElement;
    const note = byTestId('agent-skill-input-userNote') as HTMLInputElement;
    expect(query.getAttribute('aria-label')).toBe('Target query (optional)');
    typeInto(query, '  green tea ');
    typeInto(note, '   ');
    click(byTestId('agent-skill-run'));
    await flush();
    expect(calls.send).toHaveBeenCalledExactlyOnceWith('c', { page: SEEN, skillId: 'rewrite-title-meta', targetQuery: 'green tea' });
    // Started: back to the message field.
    expect(byTestId('agent-input')).not.toBeNull();
    expect(byTestId('agent-composer')!.dataset['mode']).toBe('message');

    // A refused run keeps the skill and its fields.
    calls.send.mockResolvedValueOnce('busy' as never);
    await pickSkill('plain-skill');
    expect(host.querySelectorAll('[data-testid^="agent-skill-input-"]')).toHaveLength(0);
    act(() => byTestId('agent-composer')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
    await flush();
    expect(calls.send).toHaveBeenLastCalledWith('c', { page: SEEN, skillId: 'plain-skill' });
    expect(byTestId('agent-skill')).not.toBeNull();

    // While a turn runs the Skill menu is disabled and Stop replaces Run.
    render(createElement(AgentComposer, { menus, chatId: 'c', running: true, stopChatId: 'c', inputRef, skills: SKILLS }));
    expect((byTestId('agent-skill-picker') as HTMLButtonElement).disabled).toBe(true);
    expect(byTestId('agent-skill-run')).toBeNull();
    expect(byTestId('agent-stop')).not.toBeNull();
  });

  // Phase 11 Task 9 (specs/agent-attach.feature.md): the `@` menu and the chips.
  test('composer-at-menu-attaches-a-tab', async () => {
    const inputRef = createRef<HTMLTextAreaElement>();
    render(createElement(AgentComposer, { menus, chatId: null, running: false, stopChatId: null, inputRef }));
    const field = byTestId('agent-input') as HTMLTextAreaElement;
    const type = (value: string) =>
      act(() => {
        const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
        setter.call(field, value);
        field.dispatchEvent(new Event('input', { bubbles: true }));
      });
    // An e-mail address's `@` opens nothing; one at the start of a word does.
    type('mail me@');
    expect(byTestId('agent-attach-menu')).toBeNull();
    type('Compare with @');
    await flush();
    expect(calls.attachableTabs).toHaveBeenCalledExactlyOnceWith(null);
    const options = [...host.querySelectorAll<HTMLElement>('[data-testid="agent-attach-option"]')];
    expect(options.map((option) => option.dataset['tabId'])).toEqual(['4', '5']);
    // Titles are text (an untitled tab shows its origin).
    expect(options[0]!.querySelector('bdi')!.textContent).toBe('<img src=x onerror="window.__pwned=3">Other page');
    expect(options[1]!.querySelector('bdi')!.textContent).toBe('https://blank.example');
    expect(host.querySelector('img')).toBeNull();
    // Escape closes it and keeps the text.
    act(() => field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    expect(byTestId('agent-attach-menu')).toBeNull();
    expect(field.value).toBe('Compare with @');
    // The button opens it again; picking a tab attaches it and drops nothing typed but an `@`.
    click(byTestId('agent-attach'));
    await flush();
    click(host.querySelector('[data-testid="agent-attach-option"]'));
    await flush();
    expect(calls.attachTab).toHaveBeenCalledExactlyOnceWith(null, 4, 'https://other.example');
    expect(byTestId('agent-attach-menu')).toBeNull();
    expect(field.value).toBe('Compare with @');
    type('Compare with');
    type('Compare with @');
    await flush();
    click(host.querySelector('[data-testid="agent-attach-option"]'));
    await flush();
    expect(field.value).toBe('Compare with ');
    // A refusal is said in the menu.
    calls.attachTab.mockResolvedValueOnce('full');
    click(byTestId('agent-attach'));
    await flush();
    click(host.querySelector('[data-testid="agent-attach-option"]'));
    await flush();
    expect(byTestId('agent-attach-message')!.textContent).toBe(AGENT_ATTACH_MESSAGES.full);
    // Three attached: the menu says so and asks main for nothing.
    calls.attachableTabs.mockClear();
    const three = (['tab-1', 'tab-2', 'tab-3'] as const).map((ref) => ({ ref, origin: 'https://a.example', title: 'A', state: 'ready' as const }));
    render(createElement(AgentComposer, { menus, chatId: 'c', running: false, stopChatId: null, inputRef, attachments: three }));
    // (Another chat: the open menu closed.)
    expect(byTestId('agent-attach-menu')).toBeNull();
    click(byTestId('agent-attach'));
    await flush();
    expect(byTestId('agent-attach-message')!.textContent).toBe(AGENT_ATTACH_WORDS.full);
    expect(calls.attachableTabs).not.toHaveBeenCalled();
  });

  test('composer-at-menu-drops-a-stale-list', async () => {
    const inputRef = createRef<HTMLTextAreaElement>();
    let answerA: (tabs: { tabId: number; title: string; origin: string }[]) => void = () => undefined;
    calls.attachableTabs.mockImplementationOnce(() => new Promise((resolve) => (answerA = resolve)));
    render(createElement(AgentComposer, { menus, chatId: 'a', running: false, stopChatId: null, inputRef }));
    click(byTestId('agent-attach'));
    await flush();
    // Chat B selected while A's list is on its way; B's menu opens and gets its own list first.
    render(createElement(AgentComposer, { menus, chatId: 'b', running: false, stopChatId: null, inputRef }));
    calls.attachableTabs.mockResolvedValueOnce([{ tabId: 7, title: 'B side', origin: 'https://b.example' }]);
    click(byTestId('agent-attach'));
    await flush();
    expect(calls.attachableTabs.mock.calls).toEqual([['a'], ['b']]);
    // A's late list (which lists B's tab) is dropped.
    await act(async () => answerA([{ tabId: 9, title: 'A side', origin: 'https://a.example' }]));
    const options = [...host.querySelectorAll<HTMLElement>('[data-testid="agent-attach-option"]')];
    expect(options.map((option) => option.dataset['tabId'])).toEqual(['7']);
  });

  test('composer-at-menu-drops-a-stale-attach-answer', async () => {
    const inputRef = createRef<HTMLTextAreaElement>();
    const answers: ((result: string) => void)[] = [];
    for (let i = 0; i < 3; i += 1) calls.attachTab.mockImplementationOnce(() => new Promise((resolve) => answers.push(resolve)));
    render(createElement(AgentComposer, { menus, chatId: 'a', running: false, stopChatId: null, inputRef }));
    const field = () => byTestId('agent-input') as HTMLTextAreaElement;
    const type = (value: string) =>
      act(() => {
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(field(), value);
        field().dispatchEvent(new Event('input', { bubbles: true }));
      });
    // In chat A an `@` opens the menu and three picks go to main; their answers are held.
    type('@');
    await flush();
    for (let i = 0; i < 3; i += 1) click(host.querySelector('[data-testid="agent-attach-option"]'));
    expect(calls.attachTab.mock.calls).toEqual([['a', 4, 'https://other.example'], ['a', 4, 'https://other.example'], ['a', 4, 'https://other.example']]);
    // Chat B selected: A's 'attached' answer drops no `@` from the text and moves no focus.
    render(createElement(AgentComposer, { menus, chatId: 'b', running: false, stopChatId: null, inputRef }));
    type('@ for B');
    await act(async () => answers[0]!('attached'));
    expect(field().value).toBe('@ for B');
    expect(document.activeElement).not.toBe(field());
    // B's own menu open (focus on its option): neither a refusal nor 'attached' for A touches it.
    calls.attachableTabs.mockResolvedValueOnce([{ tabId: 7, title: 'B side', origin: 'https://b.example' }]);
    type('@ for B @');
    await flush();
    const option = host.querySelector<HTMLElement>('[data-testid="agent-attach-option"]')!;
    option.focus();
    await act(async () => answers[1]!('full'));
    await act(async () => answers[2]!('attached'));
    expect([...host.querySelectorAll<HTMLElement>('[data-testid="agent-attach-option"]')].map((o) => o.dataset['tabId'])).toEqual(['7']);
    expect(byTestId('agent-attach-message')).toBeNull();
    expect(field().value).toBe('@ for B @');
    expect(document.activeElement).toBe(option);
  });

  test('composer-at-menu-keeps-a-refusal-after-reopening', async () => {
    const inputRef = createRef<HTMLTextAreaElement>();
    let answer: (result: string) => void = () => undefined;
    calls.attachTab.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    render(createElement(AgentComposer, { menus, chatId: 'a', running: false, stopChatId: null, inputRef }));
    click(byTestId('agent-attach'));
    await flush();
    click(host.querySelector('[data-testid="agent-attach-option"]'));
    // The menu is closed (Escape) and opened again before main answers.
    act(() => {
      byTestId('agent-attach-menu')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(byTestId('agent-attach-menu')).toBeNull();
    click(byTestId('agent-attach'));
    await flush();
    await act(async () => answer('full'));
    expect(byTestId('agent-attach-message')!.textContent).toBe(AGENT_ATTACH_MESSAGES.full);
  });

  test('composer-at-menu-is-a-group-of-buttons', async () => {
    const inputRef = createRef<HTMLTextAreaElement>();
    render(createElement(AgentComposer, { menus, chatId: 'c', running: false, stopChatId: null, inputRef }));
    const button = byTestId('agent-attach')!;
    expect(button.hasAttribute('aria-haspopup')).toBe(false);
    click(button);
    await flush();
    expect(button.getAttribute('aria-expanded')).toBe('true');
    const menu = byTestId('agent-attach-menu')!;
    expect(menu.getAttribute('role')).toBe('group');
    expect(menu.getAttribute('aria-label')).toBe(AGENT_ATTACH_WORDS.menuLabel);
    expect(host.querySelector('[role="menu"], [role="menuitem"]')).toBeNull();
    const options = [...menu.querySelectorAll<HTMLButtonElement>('[data-testid="agent-attach-option"]')];
    expect(options).toHaveLength(2);
    // Plain buttons in the Tab order.
    for (const option of options) {
      expect(option.tagName).toBe('BUTTON');
      expect(option.tabIndex).toBe(0);
    }
    // Escape closes it and puts focus back in the field.
    options[0]!.focus();
    act(() => options[0]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    expect(byTestId('agent-attach-menu')).toBeNull();
    expect(document.activeElement).toBe(byTestId('agent-input'));
  });

  test('attachment-chips-render-titles-as-text', async () => {
    const inputRef = createRef<HTMLTextAreaElement>();
    const title = '<script>window.__pwned=4</script><b>Evil</b> ‮tab';
    render(
      createElement(AgentComposer, {
        menus,
        chatId: 'c',
        running: false,
        stopChatId: null,
        inputRef,
        attachments: [
          { ref: 'tab-1', origin: 'https://other.example', title, state: 'ready' },
          { ref: 'tab-2', origin: 'https://gone.example', title: '', state: 'closed' },
        ],
      }),
    );
    const chips = [...host.querySelectorAll<HTMLElement>('[data-testid="agent-attachment"]')];
    expect(chips.map((chip) => [chip.dataset['ref'], chip.dataset['state']])).toEqual([
      ['tab-1', 'ready'],
      ['tab-2', 'closed'],
    ]);
    const shown = chips[0]!.querySelector<HTMLElement>('[data-testid="agent-attachment-title"]')!;
    expect(shown.tagName).toBe('BDI');
    expect(shown.getAttribute('dir')).toBe('auto');
    expect(shown.textContent).toBe(title);
    expect(shown.children).toHaveLength(0);
    expect(host.querySelector('script, b')).toBeNull();
    expect((window as { __pwned?: number }).__pwned).toBeUndefined();
    expect(chips[1]!.querySelector('[data-testid="agent-attachment-title"]')!.textContent).toBe('https://gone.example');
    expect(chips[1]!.querySelector('[data-testid="agent-attachment-state"]')!.textContent).toBe(AGENT_ATTACHMENT_STATE_LABELS.closed);
    expect(chips[0]!.querySelector('[data-testid="agent-attachment-state"]')).toBeNull();
    click(chips[1]!.querySelector('[data-testid="agent-attachment-detach"]'));
    await flush();
    expect(calls.detachTab).toHaveBeenCalledExactlyOnceWith('c', 'tab-2');
  });
});
