// @vitest-environment jsdom
// Specs: specs/floating-view.schema.ts (FloatingState), specs/permissions.spec.ts (PROMPT_ARMING_DELAY_MS,
// PERMISSION_ANSWER_NOTES), specs/browser-polish.spec.ts (FIND_*)
// Acceptance: specs/permissions.feature.md (The card), specs/browser-polish.feature.md (Matches in their sentences),
// specs/floating-view.feature.md (the view's page)
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { FIND_IN_FIELD, FIND_PAGE_MOVED, FIND_QUOTES_UNAVAILABLE } from '@app/specs/browser-polish.spec';
import type { FloatingFind, FloatingPrompt, FloatingState } from '@app/specs/floating-view.schema';
import { PROMPT_ARMING_DELAY_MS } from '@app/specs/permissions.spec';

const main = vi.hoisted(() => ({ push: null as ((state: unknown) => void) | null, taken: true as unknown, trusted: true, wait: null as Promise<unknown> | null }));
const sent = vi.hoisted(() => ({ calls: [] as [string, ...unknown[]][] }));
vi.mock('../ipc', () => {
  const said =
    (name: string, answer: () => unknown = () => true) =>
    async (...args: unknown[]) => {
      sent.calls.push([name, ...args]);
      return answer();
    };
  return {
    floatingActions: {
      watch: () => new Promise((resolve) => (main.push = resolve)),
      measured: said('measured'),
      leave: said('leave'),
      search: said('search'),
      step: said('step'),
      goTo: said('goTo'),
      closeFind: said('closeFind'),
      answer: said('answer', () => main.wait ?? main.taken),
    },
  };
});
vi.mock('../../trusted-event', () => ({ isTrustedEvent: () => main.trusted }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
vi.stubGlobal('ResizeObserver', class {
  observe() {}
  disconnect() {}
});
const { FloatingView } = await import('../FloatingView');

const ID = '0f8b2f63-3b7e-4b0e-9d43-7f1f0d6f2a11';
const prompt = (over: Partial<FloatingPrompt> = {}): FloatingPrompt => ({ id: ID, origin: 'http://kitchen.example', topLevelOrigin: null, permission: 'notifications', insecure: true, blockLasts: 'until-cleared', mayAskAgain: true, ...over });
const find = (over: Partial<FloatingFind> = {}): FloatingFind => ({ tabId: 1, text: 'tea', matchCase: false, matches: 3, active: 1, counted: true, focusSeq: 1, quotes: 'shown', reading: 7, list: null, places: null, ...over });
let version = 0;
const state = (over: Partial<FloatingState>): FloatingState => {
  const { prompt: asked = null, find: open = null } = over;
  return { version: (version += 1), key: asked || open ? `1:${asked?.id ?? ''}:${open ? 'find' : ''}` : '', shown: true, placement: 1, entry: { seq: 0, at: 'start' }, find: open, prompt: asked, ...over };
};

let host: HTMLDivElement;
let root: Root;
const show = async (over: Partial<FloatingState>) => {
  await act(async () => {
    main.push!(state(over));
    await Promise.resolve();
  });
};
const at = (id: string) => host.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const get = (id: string) => at(id)!;
const answers = () => sent.calls.filter(([name]) => name === 'answer').map(([, input]) => input);
const wait = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

/** Where Allow is on the screen: jsdom lays nothing out. */
let top = 100;
const pointer = (type: string, target: Element, init: Record<string, unknown> = {}) => {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, ...init });
  // jsdom has no PointerEvent.
  const { detail: _detail, button: _button, relatedTarget: _related, ...ours } = init;
  Object.assign(event, { pointerId: 1, pointerType: 'mouse', isPrimary: true, ...ours });
  act(() => void target.dispatchEvent(event));
};
const down = (target: Element = get('permission-allow'), init = {}) => pointer('pointerdown', target, init);
const click = (target: Element = get('permission-allow'), init = {}) => pointer('click', target, { detail: 1, ...init });
const press = (target: Element = get('permission-allow'), init = {}) => {
  down(target, init);
  pointer('pointerup', target, init);
  click(target, init);
};
/** Down and up on Allow, its click still to come. */
const downUp = () => {
  down();
  pointer('pointerup', get('permission-allow'));
};
const key = (type: 'keydown' | 'keypress' | 'keyup', name: string, target: Element, repeat = false) => act(() => void target.dispatchEvent(new KeyboardEvent(type, { key: name, bubbles: true, cancelable: true, repeat })));
const settle = () => wait(PROMPT_ARMING_DELAY_MS);

beforeEach(async () => {
  vi.useFakeTimers();
  sent.calls = [];
  top = 100;
  Object.assign(main, { push: null, taken: true, trusted: true, wait: null });
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(() => ({ x: 10, y: top, width: 300, height: 36 }) as DOMRect);
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root.render(createElement(FloatingView)));
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('the card', () => {
  test('card-shows-the-request', async () => {
    await show({ prompt: prompt({ origin: 'https://widget.example', topLevelOrigin: 'http://site.example:8080', permission: 'geolocation' }) });
    const card = get('permission-prompt');
    expect(card.getAttribute('role')).toBe('dialog');
    expect(document.getElementById(card.getAttribute('aria-labelledby')!)!.textContent).toBe('Use your location?');
    expect(document.getElementById(card.getAttribute('aria-describedby')!)!.textContent).toBe('widget.example (embedded in site.example:8080) wants to use your location');
    expect(get('permission-prompt-origin').textContent).toBe('widget.example');
    expect(get('permission-prompt-embedder').textContent).toBe(' (embedded in site.example:8080)');
    expect(get('permission-not-secure').textContent).toBe('Not secure');
    const buttons = [...card.querySelectorAll('button')];
    expect(buttons.map((button) => [button.dataset.testid, ...[...button.children].map((part) => part.textContent)])).toEqual([
      ['permission-allow', 'Allow', 'Until you quit frost'],
      ['permission-block', 'Block', 'Until you clear browsing data'],
      ['permission-dismiss', 'Not now', 'Deny this once; the site can ask again'],
    ]);
    // It took no focus.
    expect(document.activeElement).toBe(document.body);
    await show({ prompt: prompt({ insecure: false, origin: 'https://kitchen.example' }) });
    expect(at('permission-not-secure')).toBeNull();
  });

  // What a deliberate press is: `__tests__/deliberate-press.test.ts`. Here, that the card asks it.
  test('allow-waits-until-it-is-armed', async () => {
    expect(PROMPT_ARMING_DELAY_MS).toBe(750);
    await show({ prompt: prompt(), placement: 4 });
    await wait(PROMPT_ARMING_DELAY_MS - 1);
    expect(get('permission-allow').getAttribute('aria-disabled')).toBe('true');
    press();
    expect(answers()).toEqual([]);
    // The early press started the wait again.
    await wait(PROMPT_ARMING_DELAY_MS - 1);
    expect(get('permission-prompt').dataset.armed).toBe('false');
    press();
    await settle();
    expect(get('permission-prompt').dataset.armed).toBe('true');
    press();
    expect(answers()).toEqual([{ promptId: ID, decision: 'allow', placement: 4 }]);
  });

  test('allow-refused-if-the-card-moved', async () => {
    await show({ prompt: prompt() });
    await settle();
    downUp();
    // Between the press and its click, with no event to tell of it.
    top += 1;
    click();
    expect(answers()).toEqual([]);
    await settle();
    vi.stubGlobal('devicePixelRatio', 1.5);
    press();
    expect(answers()).toEqual([]);
    // Looked for while nothing is pressed, too.
    await settle();
    expect(get('permission-prompt').dataset.armed).toBe('true');
    top += 40;
    await wait(100);
    expect(get('permission-prompt').dataset.armed).toBe('false');
    vi.stubGlobal('devicePixelRatio', 1);
  });

  test('allow-refused-if-the-press-began-too-early', async () => {
    await show({ prompt: prompt() });
    await wait(PROMPT_ARMING_DELAY_MS - 10);
    down();
    await wait(10);
    expect(get('permission-prompt').dataset.armed).toBe('true');
    pointer('pointerup', get('permission-allow'));
    click();
    expect(answers()).toEqual([]);
    // Enter held since before: its repeats don't answer. A key pressed on purpose does.
    await settle();
    get('permission-allow').focus();
    key('keydown', 'Enter', get('permission-allow'), true);
    key('keypress', 'Enter', get('permission-allow'), true);
    click(get('permission-allow'), { detail: 0, pointerType: '' });
    expect(answers()).toEqual([]);
    await settle();
    key('keydown', 'Enter', get('permission-allow'));
    key('keypress', 'Enter', get('permission-allow'));
    click(get('permission-allow'), { detail: 0, pointerType: '' });
    expect(answers()).toHaveLength(1);
  });

  test('allow-refused-for-a-doubtful-press', async () => {
    await show({ prompt: prompt() });
    for (const spoil of [
      () => (main.trusted = false),
      // A script's click: like an assistive technology's, it has no press and no count, but the browser didn't make it.
      () => {
        main.trusted = false;
        click(get('permission-allow'), { pointerType: '', detail: 0 });
      },
      () => press(get('permission-allow'), { detail: 2 }),
      // Let go off the button.
      () => {
        down();
        pointer('pointerup', get('permission-block'));
        click();
      },
    ]) {
      await settle();
      expect(get('permission-prompt').dataset.armed).toBe('true');
      spoil();
      if (!main.trusted) press();
      main.trusted = true;
      expect(answers()).toEqual([]);
    }
    // The assistive technology's own counts.
    await settle();
    click(get('permission-allow'), { pointerType: '', detail: 0 });
    expect(answers()).toHaveLength(1);
  });

  test('allow-waits-while-the-view-is-hidden', async () => {
    const visible = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    await show({ prompt: prompt() });
    await settle();
    expect(get('permission-prompt').dataset.armed).toBe('false');
    visible.mockReturnValue('visible');
    act(() => void document.dispatchEvent(new Event('visibilitychange')));
    await wait(PROMPT_ARMING_DELAY_MS - 1);
    expect(get('permission-prompt').dataset.armed).toBe('false');
    await wait(1);
    expect(get('permission-prompt').dataset.armed).toBe('true');
  });

  // specs/permissions.feature.md — allow-waits-while-detached
  test('allow-waits-while-detached', async () => {
    await show({ prompt: prompt(), placement: 1 });
    await settle();
    const allow = get('permission-allow');
    expect(allow.getAttribute('aria-disabled')).toBe('false');
    await show({ prompt: prompt(), placement: 2, shown: false });
    expect(document.visibilityState).toBe('visible');
    await settle();
    expect(allow.getAttribute('aria-disabled')).toBe('true');
    await show({ prompt: prompt(), placement: 3, shown: true });
    await wait(PROMPT_ARMING_DELAY_MS - 1);
    expect(allow.getAttribute('aria-disabled')).toBe('true');
    await wait(1);
    expect(allow.getAttribute('aria-disabled')).toBe('false');
  });

  test('allow-waits-again-when-the-window-is-back', async () => {
    await show({ prompt: prompt() });
    await settle();
    const armed = () => get('permission-prompt').dataset.armed;
    const back = () => act(() => void window.dispatchEvent(new Event('focus')));
    back();
    expect(armed()).toBe('false');
    // Back again half way: a whole wait from then.
    await wait(PROMPT_ARMING_DELAY_MS / 2);
    back();
    await wait(PROMPT_ARMING_DELAY_MS - 1);
    expect(armed()).toBe('false');
    await wait(1);
    expect(armed()).toBe('true');
  });

  test('a-card-that-went-leaves-no-timer', async () => {
    await show({});
    const before = vi.getTimerCount();
    await show({ prompt: prompt() });
    expect(vi.getTimerCount()).toBeGreaterThan(before);
    await show({});
    expect(vi.getTimerCount()).toBe(before);
  });

  test('allow-rearms-on-a-new-placement', async () => {
    await show({ prompt: prompt(), placement: 1 });
    await settle();
    downUp();
    await show({ prompt: prompt(), placement: 2 });
    expect(get('permission-prompt').dataset.armed).toBe('false');
    click();
    expect(answers()).toEqual([]);
    await wait(PROMPT_ARMING_DELAY_MS - 1);
    expect(get('permission-prompt').dataset.armed).toBe('false');
    // Another request in the same place.
    await wait(PROMPT_ARMING_DELAY_MS);
    const other = '1f8b2f63-3b7e-4b0e-9d43-7f1f0d6f2a11';
    await show({ prompt: prompt({ id: other }), placement: 3 });
    press();
    expect(answers()).toEqual([]);
    await settle();
    press();
    expect(answers()).toEqual([{ promptId: other, decision: 'allow', placement: 3 }]);
  });

  test('allow-refused-by-main-can-be-given-again', async () => {
    main.taken = false;
    await show({ prompt: prompt() });
    await settle();
    get('permission-allow').focus();
    await act(async () => press());
    await wait(0);
    expect(get('permission-prompt').dataset.armed).toBe('false');
    expect(document.activeElement).toBe(get('permission-allow'));
    await wait(PROMPT_ARMING_DELAY_MS);
    await act(async () => press());
    expect(answers()).toHaveLength(2);
  });

  test('block-not-now-and-esc-always-work', async () => {
    for (const [give, decision] of [
      [() => press(get('permission-block')), 'block'],
      [() => press(get('permission-dismiss')), 'dismiss'],
      [() => key('keydown', 'Escape', get('permission-block')), 'dismiss'],
    ] as const) {
      sent.calls = [];
      await show({});
      await show({ prompt: prompt() });
      give();
      expect(answers()).toEqual([{ promptId: ID, decision, placement: 1 }]);
    }
    // While an Allow is on its way to main, too (it takes whichever comes first), and nothing is allowed after it.
    sent.calls = [];
    main.wait = new Promise(() => {});
    await show({});
    await show({ prompt: prompt() });
    await settle();
    press();
    press(get('permission-block'));
    press(get('permission-dismiss'));
    press();
    expect(answers().map((input) => (input as { decision: string }).decision)).toEqual(['allow', 'block']);
    // Denied first: an Allow after it, however deliberate, is not sent.
    sent.calls = [];
    await show({});
    await show({ prompt: prompt() });
    await settle();
    press(get('permission-block'));
    press();
    expect(answers()).toEqual([{ promptId: ID, decision: 'block', placement: 1 }]);
  });

  test('a-press-that-began-before-answers-nothing', async () => {
    vi.spyOn(document, 'hasFocus').mockReturnValue(true);
    await show({ prompt: prompt() });
    get('permission-block').focus();
    key('keydown', 'Escape', get('permission-block'));
    expect(answers()).toHaveLength(1);
    // The next request takes its place, and the focus: on the card, not on an answer.
    const next = '1f8b2f63-3b7e-4b0e-9d43-7f1f0d6f2a11';
    await show({ prompt: prompt({ id: next }), find: find({ focusSeq: 0 }) });
    expect(document.activeElement).toBe(get('permission-prompt'));
    // Escape held on, Enter or Space held on: not for this one, wherever the focus is.
    const native = (target: Element, name: string) => {
      const event = new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, repeat: true });
      act(() => void target.dispatchEvent(event));
      return event.defaultPrevented;
    };
    for (const target of ['permission-prompt', 'permission-block', 'permission-dismiss']) {
      get(target).focus();
      for (const name of ['Escape', 'Enter', ' ']) expect(native(get(target), name), `${name} on ${target}`).toBe(true);
    }
    // The second click of a double click began on the last one's answer.
    press(get('permission-block'), { detail: 2 });
    // Nor does it close Find.
    native(get('find-input'), 'Escape');
    expect(answers()).toHaveLength(1);
    expect(sent.calls.filter(([name]) => name === 'closeFind')).toEqual([]);
    // A fresh one answers at once.
    key('keydown', 'Escape', get('permission-prompt'));
    expect(answers().at(-1)).toMatchObject({ promptId: next, decision: 'dismiss' });
  });
});

describe('the find panel', () => {
  const row = (before: string, after: string) => ({ before, match: 'tea', after });
  const list = { from: 1, rows: [row('A jar, loose ', ' and a little…'), null, row('…strain the ', ' twice')] };

  test('find-panel-lists-sentences', async () => {
    await show({ find: find({ list, active: 3, places: { title: true, description: false, headings: null } }) });
    const matches = [...host.querySelectorAll<HTMLElement>('[data-testid="find-match"]')];
    expect(matches.map((match) => match.textContent)).toEqual(['A jar, loose tea and a little…', FIND_IN_FIELD, '…strain the tea twice']);
    expect(matches.map((match) => match.getAttribute('aria-current'))).toEqual([null, null, 'true']);
    expect(matches[0]!.querySelector('b')!.textContent).toBe('tea');
    expect(get('find-count').textContent).toBe('3 of 3');
    expect(get('find-note').textContent).toBe('In the title. Not in the meta description.');
    act(() => matches[1]!.click());
    expect(sent.calls).toContainEqual(['goTo', 1, 7, 2]);
    // Page text is text.
    await show({ find: find({ list: { from: 1, rows: [{ before: '<img src=x onerror=alert(1)>', match: '<b>', after: '' }] }, matches: 1 }) });
    expect(host.querySelector('img')).toBeNull();
    expect(host.querySelector('[data-testid="find-match"]')!.textContent).toBe('<img src=x onerror=alert(1)><b>');
    // Not all of them: which.
    await show({ find: find({ list: { ...list, from: 51 }, matches: 230, active: 52 }) });
    expect(host.textContent).toContain('Matches 51 to 53 of 230');
    // No list to show, and why.
    await show({ find: find({ quotes: 'unavailable' }) });
    expect(host.querySelector('[data-testid="find-match"]')).toBeNull();
    expect(get('find-note').textContent).toBe(FIND_QUOTES_UNAVAILABLE);
    await show({ find: find({ quotes: 'moved' }) });
    expect(get('find-note').textContent).toBe(FIND_PAGE_MOVED);
  });

  test('active-sentence-is-kept-in-view', async () => {
    // Chromium answers a promise for the end of the scroll: it is not an effect's clean-up.
    const scrolled = vi.fn(async () => {});
    Element.prototype.scrollIntoView = scrolled as never;
    try {
      await show({ find: find({ list, active: 1 }) });
      await show({ find: find({ list, active: 3 }) });
      expect(scrolled.mock.contexts.map((el) => (el as unknown as Element).textContent)).toEqual(['A jar, loose tea and a little…', '…strain the tea twice']);
      await show({ find: find({ matches: 0, active: 0, quotes: 'none' }) });
      expect(at('find-input')).not.toBeNull();
    } finally {
      delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
    }
  });

  test('find-says-no-count-before-there-is-one', async () => {
    // Not "No results" (nobody counted), and a step still goes: it finds out.
    await show({ find: find({ counted: false, matches: 0, active: 0, quotes: 'moved' }) });
    expect(get('find-count').textContent).toBe('');
    expect(get('find-count').dataset.empty).toBe('false');
    expect(get('find-next').getAttribute('aria-disabled')).toBe('false');
    act(() => get('find-next').click());
    expect(sent.calls).toContainEqual(['step', 1, true]);
    // Counted, and there are none.
    await show({ find: find({ matches: 0, active: 0, quotes: 'none' }) });
    expect(get('find-count').textContent).toBe('No results');
    expect(get('find-next').getAttribute('aria-disabled')).toBe('true');
  });

  test('find-says-nothing-of-what-it-does-not-know', async () => {
    await show({ find: find({ places: { title: null, description: null, headings: true } }) });
    expect(get('find-note').textContent).toBe('In the headings.');
    await show({ find: find({ places: { title: false, description: null, headings: null } }) });
    expect(get('find-note').textContent).toBe('Not in the title.');
  });

  test('find-steps-keep-the-focus', async () => {
    await show({ find: find() });
    get('find-next').focus();
    act(() => get('find-next').click());
    expect(sent.calls).toContainEqual(['step', 1, true]);
    sent.calls = [];
    // The page lost its last match: the button does nothing, and keeps the focus.
    await show({ find: find({ matches: 0, active: 0, quotes: 'none' }) });
    expect(get('find-next').getAttribute('aria-disabled')).toBe('true');
    expect(document.activeElement).toBe(get('find-next'));
    act(() => get('find-next').click());
    expect(sent.calls.filter(([name]) => name === 'step')).toEqual([]);
    key('keydown', 'Escape', get('find-next'));
    expect(sent.calls).toContainEqual(['closeFind', 1]);
  });

  test('request-is-asked-under-the-field', async () => {
    await show({ find: find({ list, places: { title: true, description: false, headings: null } }), prompt: prompt() });
    // Nothing the page can change is drawn above the answers.
    expect(at('find-match')).toBeNull();
    expect(at('find-note')).toBeNull();
    expect(get('find-bar').compareDocumentPosition(get('permission-prompt')) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
    vi.spyOn(document, 'hasFocus').mockReturnValue(true);
    get('permission-block').focus();
    // Answered: focus goes to the field, not nowhere.
    await show({ find: find({ list }) });
    expect(document.activeElement).toBe(get('find-input'));
    expect(at('find-match')).not.toBeNull();
    // A request takes the list away, with the sentence that had the focus.
    at('find-match')!.focus();
    await show({ find: find({ list }), prompt: prompt() });
    expect(document.activeElement).toBe(get('find-input'));
  });

  test('keys-of-an-input-method-are-its-own', async () => {
    await show({ find: find() });
    for (const name of ['Escape', 'Enter']) act(() => void get('find-input').dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, isComposing: true })));
    expect(sent.calls.filter(([name]) => name === 'closeFind' || name === 'step')).toEqual([]);
  });
});

describe('the view', () => {
  test('view-says-how-high-it-is', async () => {
    await show({ prompt: prompt() });
    expect(sent.calls.filter(([name]) => name === 'measured').at(-1)).toEqual(['measured', `1:${ID}:`, 36]);
    sent.calls = [];
    // Empty: it draws nothing and says nothing.
    await show({});
    expect(host.textContent).toBe('');
    expect(sent.calls).toEqual([]);
  });

  test('entry-focuses-the-card-not-an-answer', async () => {
    await show({ prompt: prompt(), entry: { seq: 3, at: 'start' } });
    // The count at load is history.
    expect(document.activeElement).toBe(document.body);
    for (const [seq, where] of [[4, 'start'], [5, 'end']] as const) {
      (document.activeElement as HTMLElement).blur();
      await show({ prompt: prompt(), entry: { seq, at: where } });
      expect(document.activeElement).toBe(get('permission-prompt'));
    }
    await show({ find: find(), prompt: prompt(), entry: { seq: 6, at: 'start' } });
    expect(document.activeElement).toBe(get('find-input'));
    // Past either end: out of the view, leaving nothing focused to do it again.
    act(() => get('floating-edge-after').focus());
    expect(sent.calls).toContainEqual(['leave', 'after']);
    expect(document.activeElement).toBe(document.body);
    act(() => get('floating-edge-before').focus());
    expect(sent.calls).toContainEqual(['leave', 'before']);
  });

  // The view gets its focus back (something of the chrome's had covered it): `floating-view.feature.md`, Focus.
  describe('the focus is back', () => {
    const rows = { from: 1, rows: [{ before: 'loose ', match: 'tea', after: '' }, { before: 'strain the ', match: 'tea', after: '' }] };
    const active = () => (document.activeElement as HTMLElement).dataset.testid;
    let focused: { mockReturnValue(value: boolean): unknown };
    const away = () => {
      focused.mockReturnValue(false);
      window.dispatchEvent(new Event('blur'));
    };
    const back = () => {
      focused.mockReturnValue(true);
      act(() => void window.dispatchEvent(new Event('focus')));
    };
    beforeEach(() => {
      focused = vi.spyOn(document, 'hasFocus').mockReturnValue(true);
    });

    test('focus-comes-back-to-what-is-there', async () => {
      const searching = find({ list: rows, matches: 2 });
      // A sentence had it, and went meanwhile: for a request asked under the field, or as the page changed its route.
      for (const next of [{ find: searching, prompt: prompt() }, { find: find({ quotes: 'moved', counted: false, matches: 0, active: 0 }) }]) {
        await show({ find: searching });
        host.querySelectorAll<HTMLElement>('[data-testid="find-match"]')[1]!.focus();
        expect(active()).toBe('find-match');
        away();
        await show(next);
        // The view takes nothing while the focus is elsewhere.
        expect(document.activeElement).toBe(document.body);
        back();
        expect(active()).toBe('find-input');
      }
      // The request it was in has gone, and another one is asked.
      await show({ prompt: prompt() });
      get('permission-prompt').focus();
      away();
      await show({ prompt: prompt({ id: ID.replace('0', '1') }) });
      back();
      expect(active()).toBe('permission-prompt');
      // Still there: it keeps it. And where there was none, none is taken.
      await show({ find: searching });
      get('find-next').focus();
      away();
      back();
      expect(active()).toBe('find-next');
      get('find-next').blur();
      away();
      back();
      expect(document.activeElement).toBe(document.body);
    });

    test('focus-never-comes-back-to-an-answer', async () => {
      await show({ find: find(), prompt: prompt() });
      for (const id of ['permission-allow', 'permission-block', 'permission-dismiss']) {
        get(id).focus();
        away();
        back();
        expect(active(), id).toBe('permission-prompt');
      }
      // A press that brings the focus here still answers with Block.
      get('permission-block').focus();
      away();
      back();
      press(get('permission-block'));
      expect(answers()).toMatchObject([{ decision: 'block' }]);
    });
  });

  test('floating-page-has-the-strict-csp', () => {
    const read = (file: string) => readFileSync(path.resolve(import.meta.dirname, '../..', file), 'utf8');
    const page = read('floating.html');
    // The CSP is a header, main's for every `app://app` document (security/register.ts): the page relies on nothing it forbids.
    expect(page).not.toMatch(/<style|style=|\son\w+=|<script(?![^>]*\ssrc=)/);
    expect(page.replace('./floating/main.tsx', './main.tsx')).toBe(read('index.html'));
  });
});
