// @vitest-environment jsdom
// Specs: specs/floating-view.schema.ts (FloatingState), specs/permissions.spec.ts (PROMPT_ARMING_DELAY_MS,
// PROMPT_POINTER_SETTLE_MS, PERMISSION_ANSWER_NOTES), specs/browser-polish.spec.ts (FIND_*)
// Acceptance: specs/permissions.feature.md (The card), specs/browser-polish.feature.md (Matches in their sentences),
// specs/floating-view.feature.md (the view's page)
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { FIND_IN_FIELD, FIND_PAGE_MOVED, FIND_QUOTES_UNAVAILABLE } from '@app/specs/browser-polish.spec';
import type { FloatingFind, FloatingPrompt, FloatingState } from '@app/specs/floating-view.schema';
import { PROMPT_ARMING_DELAY_MS, PROMPT_POINTER_SETTLE_MS } from '@app/specs/permissions.spec';

const main = vi.hoisted(() => ({ push: null as ((state: unknown) => void) | null, taken: true, trusted: true }));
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
      answer: said('answer', () => main.taken),
    },
  };
});
vi.mock('../trusted-event', () => ({ isTrustedEvent: () => main.trusted }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
vi.stubGlobal('ResizeObserver', class {
  observe() {}
  disconnect() {}
});
const { FloatingView } = await import('../FloatingView');

const ID = '0f8b2f63-3b7e-4b0e-9d43-7f1f0d6f2a11';
const prompt = (over: Partial<FloatingPrompt> = {}): FloatingPrompt => ({ id: ID, origin: 'http://kitchen.example', topLevelOrigin: null, permission: 'notifications', insecure: true, blockLasts: 'until-cleared', mayAskAgain: true, ...over });
const find = (over: Partial<FloatingFind> = {}): FloatingFind => ({ tabId: 1, text: 'tea', matchCase: false, matches: 3, active: 1, focusSeq: 1, quotes: 'shown', reading: 7, list: null, places: null, ...over });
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
  click(target, init);
};
const key = (type: 'keydown' | 'keyup', name: string, target: Element, repeat = false) => act(() => void target.dispatchEvent(new KeyboardEvent(type, { key: name, bubbles: true, cancelable: true, repeat })));
/** The pointer rests on the card until Allow is armed and may be pressed. */
const settle = async () => {
  pointer('pointerover', get('permission-allow'));
  await wait(PROMPT_ARMING_DELAY_MS);
};

beforeEach(async () => {
  vi.useFakeTimers();
  sent.calls = [];
  top = 100;
  Object.assign(main, { push: null, taken: true, trusted: true });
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

  test('allow-waits-until-it-is-armed', async () => {
    await show({ prompt: prompt(), placement: 4 });
    pointer('pointerover', get('permission-allow'));
    await wait(PROMPT_ARMING_DELAY_MS - 1);
    expect(get('permission-allow').getAttribute('aria-disabled')).toBe('true');
    press();
    expect(answers()).toEqual([]);
    // The early press started the wait again.
    await wait(PROMPT_ARMING_DELAY_MS - 1);
    expect(get('permission-prompt').dataset.armed).toBe('false');
    press();
    await wait(PROMPT_ARMING_DELAY_MS);
    expect(get('permission-prompt').dataset.armed).toBe('true');
    press();
    expect(answers()).toEqual([{ promptId: ID, decision: 'allow', placement: 4 }]);
  });

  test('allow-refused-if-the-card-moved', async () => {
    await show({ prompt: prompt() });
    await settle();
    down();
    // Between the press and its click, with no event to tell of it.
    top += 1;
    click();
    expect(answers()).toEqual([]);
    await wait(PROMPT_ARMING_DELAY_MS);
    vi.stubGlobal('devicePixelRatio', 1.5);
    press();
    expect(answers()).toEqual([]);
    // Looked for while nothing is pressed, too.
    await wait(PROMPT_ARMING_DELAY_MS);
    expect(get('permission-prompt').dataset.armed).toBe('true');
    top += 40;
    await wait(100);
    expect(get('permission-prompt').dataset.armed).toBe('false');
    vi.stubGlobal('devicePixelRatio', 1);
  });

  test('allow-refused-if-the-press-began-too-early', async () => {
    await show({ prompt: prompt() });
    pointer('pointerover', get('permission-allow'));
    await wait(PROMPT_ARMING_DELAY_MS - 10);
    down();
    await wait(10);
    expect(get('permission-prompt').dataset.armed).toBe('true');
    click();
    expect(answers()).toEqual([]);
    // Down in one armed stretch, up in the next.
    await wait(PROMPT_ARMING_DELAY_MS);
    down();
    top += 5;
    await wait(100 + PROMPT_ARMING_DELAY_MS);
    expect(get('permission-prompt').dataset.armed).toBe('true');
    click();
    expect(answers()).toEqual([]);
    // Enter held since before: its repeats don't answer. A key pressed on purpose does.
    await wait(PROMPT_ARMING_DELAY_MS);
    key('keydown', 'Enter', get('permission-allow'), true);
    click(get('permission-allow'), { detail: 0, pointerType: '' });
    expect(answers()).toEqual([]);
    await wait(PROMPT_ARMING_DELAY_MS);
    key('keydown', 'Enter', get('permission-allow'));
    click(get('permission-allow'), { detail: 0, pointerType: '' });
    expect(answers()).toHaveLength(1);
  });

  test('allow-refused-if-the-pointer-just-arrived', async () => {
    await show({ prompt: prompt() });
    await wait(PROMPT_ARMING_DELAY_MS);
    pointer('pointerover', get('permission-allow'));
    await wait(PROMPT_POINTER_SETTLE_MS - 1);
    press();
    expect(answers()).toEqual([]);
    // It left (onto a page's own popup over the card, say) and is back for the press only.
    await wait(PROMPT_ARMING_DELAY_MS);
    pointer('pointerout', get('permission-allow'), { relatedTarget: null });
    pointer('pointerover', get('permission-allow'));
    press();
    expect(answers()).toEqual([]);
    await wait(PROMPT_ARMING_DELAY_MS);
    press();
    expect(answers()).toHaveLength(1);
  });

  test('allow-by-touch-takes-a-second-tap', async () => {
    await show({ prompt: prompt() });
    await wait(PROMPT_ARMING_DELAY_MS);
    const touch = { pointerType: 'touch', pointerId: 5 };
    press(get('permission-allow'), touch);
    expect(answers()).toEqual([]);
    await wait(PROMPT_ARMING_DELAY_MS);
    press(get('permission-allow'), touch);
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
      () => {
        down();
        pointer('mousedown', get('permission-allow'), { button: 2 });
        click();
      },
      () => {
        down();
        pointer('pointercancel', get('permission-allow'));
        click();
      },
      () => {
        down();
        act(() => void window.dispatchEvent(new Event('blur')));
        click();
      },
      () => {
        down();
        click(get('permission-allow'), { pointerId: 2 });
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

  test('allow-rearms-on-a-new-placement', async () => {
    await show({ prompt: prompt(), placement: 1 });
    await settle();
    down();
    await show({ prompt: prompt(), placement: 2 });
    expect(get('permission-prompt').dataset.armed).toBe('false');
    click();
    expect(answers()).toEqual([]);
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
    press();
    await wait(0);
    expect(get('permission-prompt').dataset.armed).toBe('false');
    expect(document.activeElement).toBe(get('permission-allow'));
    await wait(PROMPT_ARMING_DELAY_MS);
    press();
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
  });
});

describe('the find panel', () => {
  const row = (before: string, after: string) => ({ before, match: 'tea', after });
  const list = { from: 1, rows: [row('A jar, loose ', ' and a little…'), null, row('…strain the ', ' twice')] };

  test('find-panel-lists-sentences', async () => {
    await show({ find: find({ list, active: 3, places: { title: true, description: false, headings: false } }) });
    const matches = [...host.querySelectorAll<HTMLElement>('[data-testid="find-match"]')];
    expect(matches.map((match) => match.textContent)).toEqual(['A jar, loose tea and a little…', FIND_IN_FIELD, '…strain the tea twice']);
    expect(matches.map((match) => match.getAttribute('aria-current'))).toEqual([null, null, 'true']);
    expect(matches[0]!.querySelector('b')!.textContent).toBe('tea');
    expect(get('find-count').textContent).toBe('3 of 3');
    expect(get('find-note').textContent).toBe('In the title. Not in the meta description or headings.');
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
    await show({ find: find({ list, places: { title: true, description: false, headings: false } }), prompt: prompt() });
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

  test('floating-page-has-the-strict-csp', () => {
    const read = (file: string) => readFileSync(path.resolve(import.meta.dirname, '../..', file), 'utf8');
    const page = read('floating.html');
    // The CSP is a header, main's for every `app://app` document (security/register.ts): the page relies on nothing it forbids.
    expect(page).not.toMatch(/<style|style=|\son\w+=|<script(?![^>]*\ssrc=)/);
    expect(page.replace('./floating/main.tsx', './main.tsx')).toBe(read('index.html'));
  });
});
