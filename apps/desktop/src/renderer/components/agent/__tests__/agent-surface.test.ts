// @vitest-environment jsdom
// Spec: specs/agent-surfaces.spec.ts (AgentSurfaceView, surfaceFixtureView, ISSUE_SEVERITY_LABELS, AGENT_SURFACE_LIMITS,
// isSuggestionLabel, SURFACE_TEST_IDS)
// Acceptance: specs/agent-surfaces.feature.md (surface-draws-the-view, suggestions-rest-while-running, label-is-what-is-sent)
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { AGENT_SURFACE_LIMITS, ISSUE_SEVERITY_LABELS, SURFACE_TEST_IDS, isSuggestionLabel, surfaceFixtureView, type AgentSurfaceView } from '@app/specs/agent-surfaces.spec';
import { AGENT_POLISH_TEST_IDS, AGENT_REPLY_WORDS } from '@app/specs/agent-panel.spec';
import AgentSurface from '../AgentSurface';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
const draw = (surface: AgentSurfaceView, enabled: boolean, onPress: (label: string) => Promise<boolean>) => act(() => root.render(createElement(AgentSurface, { surface, enabled, onPress })));
const all = (id: string) => [...host.querySelectorAll<HTMLElement>(`[data-testid="${id}"]`)];
const suggestions = () => all(SURFACE_TEST_IDS.suggestion) as HTMLButtonElement[];
const press = (button: HTMLElement) => button.dispatchEvent(new MouseEvent('click', { bubbles: true }));
const flush = () => act(async () => undefined);

/** A press answer the test settles: whether the send started a turn. */
function deferred() {
  let settle: (started: boolean) => void = () => undefined;
  const promise = new Promise<boolean>((resolve) => (settle = resolve));
  return { promise, settle };
}

beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe('surface-draws-the-view', () => {
  test('the fixture: its metric, its issues in order and its suggestions', () => {
    draw(surfaceFixtureView('call-7'), true, async () => true);
    const surface = all(SURFACE_TEST_IDS.surface);
    expect(surface).toHaveLength(1);
    expect(surface[0]!.dataset['surface']).toBe('call-7');

    const [metric] = all(SURFACE_TEST_IDS.metric);
    expect(metric!.dataset['tone']).toBe('warn');
    expect(metric!.textContent).toContain('Health score');
    expect(metric!.textContent).toContain('72');
    expect(metric!.textContent).toContain('out of 100');

    const lists = all(SURFACE_TEST_IDS.issues);
    expect(lists).toHaveLength(1);
    expect(lists[0]!.textContent).toContain('Fix first');
    const issues = all(SURFACE_TEST_IDS.issue);
    expect(issues.map((issue) => issue.dataset['severity'])).toEqual(['error', 'warning', 'notice']);
    expect(issues[0]!.textContent).toBe(`Title is missingThe page has no <title> element.${ISSUE_SEVERITY_LABELS.error}`);
    expect(issues[1]!.textContent).toBe(`Meta description is short48 characters; aim for 120 to 160.${ISSUE_SEVERITY_LABELS.warning}`);
    // No detail: nothing drawn for it.
    expect(issues[2]!.textContent).toBe(`One image has no alt text${ISSUE_SEVERITY_LABELS.notice}`);

    expect(suggestions().map((button) => button.textContent)).toEqual(['Explain the title issue', 'Show every warning on this page']);
    for (const button of suggestions()) {
      expect(button.tagName).toBe('BUTTON');
      expect(button.type).toBe('button');
      expect(button.disabled).toBe(false);
    }
    // Items keep the root's order: the metric, the issues, then the suggestions.
    const order = all(SURFACE_TEST_IDS.surface)[0]!.querySelectorAll(`[data-testid="${SURFACE_TEST_IDS.metric}"], [data-testid="${SURFACE_TEST_IDS.issues}"], [data-testid="${SURFACE_TEST_IDS.suggestion}"]`);
    expect([...order].map((el) => (el as HTMLElement).dataset['testid'])).toEqual([SURFACE_TEST_IDS.metric, SURFACE_TEST_IDS.issues, SURFACE_TEST_IDS.suggestion, SURFACE_TEST_IDS.suggestion]);
  });

  test('a metric without a caption, an issue list without a heading, and each tone', () => {
    const view: AgentSurfaceView = {
      surfaceId: 'call-8',
      items: [
        { kind: 'metric', id: 'a', label: 'Words', value: '1,204', caption: null, tone: 'good' },
        { kind: 'metric', id: 'b', label: 'Errors', value: '3', caption: null, tone: 'bad' },
        { kind: 'metric', id: 'c', label: 'Links', value: '40', caption: null, tone: 'neutral' },
        { kind: 'issues', id: 'd', heading: null, issues: [{ severity: 'notice', title: 'One', detail: null }] },
      ],
    };
    draw(view, true, async () => true);
    const metrics = all(SURFACE_TEST_IDS.metric);
    expect(metrics.map((metric) => metric.dataset['tone'])).toEqual(['good', 'bad', 'neutral']);
    expect(metrics[0]!.textContent).toBe('Words1,204');
    expect(all(SURFACE_TEST_IDS.issues)[0]!.textContent).toBe(`One${ISSUE_SEVERITY_LABELS.notice}`);
    expect(suggestions()).toEqual([]);
  });

  test('an issue list puts its most serious first, equal ones in the order given; suggestions stand under "Ask next"', () => {
    const issue = (severity: 'error' | 'warning' | 'notice', title: string) => ({ severity, title, detail: null });
    const view: AgentSurfaceView = {
      surfaceId: 'call-10',
      items: [
        { kind: 'issues', id: 'i', heading: null, issues: [issue('notice', 'N'), issue('error', 'E1'), issue('warning', 'W'), issue('error', 'E2')] },
        { kind: 'suggestion', id: 's', label: 'Explain E1' },
      ],
    };
    draw(view, true, async () => true);
    expect(all(SURFACE_TEST_IDS.issue).map((el) => el.textContent)).toEqual([`E1${ISSUE_SEVERITY_LABELS.error}`, `E2${ISSUE_SEVERITY_LABELS.error}`, `W${ISSUE_SEVERITY_LABELS.warning}`, `N${ISSUE_SEVERITY_LABELS.notice}`]);
    const [next] = all(AGENT_POLISH_TEST_IDS.askNext);
    expect(next!.textContent).toContain(AGENT_REPLY_WORDS.askNext);
    expect(next!.contains(suggestions()[0]!)).toBe(true);
  });

  test('markup in a value stays text', () => {
    const markup = '<img src=x onerror="window.__pwnedSurface=1"><script>window.__pwnedSurface=2</script><b>bold</b>';
    const view: AgentSurfaceView = {
      surfaceId: 'call-9',
      items: [
        { kind: 'metric', id: 'm', label: markup, value: '<i>1</i>', caption: markup, tone: 'neutral' },
        { kind: 'issues', id: 'i', heading: markup, issues: [{ severity: 'error', title: markup, detail: markup }] },
        { kind: 'suggestion', id: 's', label: '<b>Explain</b> this' },
      ],
    };
    draw(view, true, async () => true);
    expect(host.querySelector('img, script, b, i')).toBeNull();
    expect((window as { __pwnedSurface?: number }).__pwnedSurface).toBeUndefined();
    expect(all(SURFACE_TEST_IDS.metric)[0]!.textContent).toBe(`${markup}<i>1</i>${markup}`);
    expect(all(SURFACE_TEST_IDS.issue)[0]!.textContent).toBe(`${markup}${markup}${ISSUE_SEVERITY_LABELS.error}`);
    expect(suggestions()[0]!.textContent).toBe('<b>Explain</b> this');
  });
});

describe('suggestions-rest-while-running', () => {
  test('two rapid presses send once, and a started turn keeps every suggestion disabled', async () => {
    const answer = deferred();
    const onPress = vi.fn(() => answer.promise);
    draw(surfaceFixtureView('call-1'), true, onPress);
    const [first, second] = suggestions();
    act(() => {
      press(first!);
      press(first!);
      press(second!);
    });
    expect(onPress).toHaveBeenCalledExactlyOnceWith('Explain the title issue');
    // Latched at once, before main answers.
    expect(suggestions().every((button) => button.disabled)).toBe(true);
    answer.settle(true);
    await flush();
    expect(suggestions().every((button) => button.disabled)).toBe(true);
    act(() => press(second!));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  test('a press whose send was refused releases the suggestions', async () => {
    const onPress = vi.fn(async () => false);
    draw(surfaceFixtureView('call-1'), true, onPress);
    act(() => press(suggestions()[1]!));
    await flush();
    expect(onPress).toHaveBeenCalledExactlyOnceWith('Show every warning on this page');
    expect(suggestions().every((button) => !button.disabled)).toBe(true);
    // ... and a press after that sends again.
    act(() => press(suggestions()[0]!));
    await flush();
    expect(onPress).toHaveBeenLastCalledWith('Explain the title issue');
    expect(onPress).toHaveBeenCalledTimes(2);
  });

  test('a press whose send failed outright releases the suggestions', async () => {
    const onPress = vi.fn(async (): Promise<boolean> => {
      throw new Error('ipc');
    });
    draw(surfaceFixtureView('call-1'), true, onPress);
    act(() => press(suggestions()[0]!));
    await flush();
    expect(suggestions().every((button) => !button.disabled)).toBe(true);
  });

  test("a disabled surface's suggestions do nothing", () => {
    const onPress = vi.fn(async () => true);
    draw(surfaceFixtureView('call-1'), false, onPress);
    expect(suggestions().every((button) => button.disabled)).toBe(true);
    act(() => suggestions().forEach(press));
    expect(onPress).not.toHaveBeenCalled();
  });
});

describe('label-is-what-is-sent', () => {
  test('an 80-character label is drawn whole and sent as it is', () => {
    const label = `Explain why this page's title is missing and how I should write a better one now`;
    expect(label).toHaveLength(AGENT_SURFACE_LIMITS.maxLabelChars);
    expect(isSuggestionLabel(label)).toBe(true);
    const onPress = vi.fn(async () => true);
    draw({ surfaceId: 'call-2', items: [{ kind: 'suggestion', id: 'long', label }] }, true, onPress);
    const [button] = suggestions();
    // One text node: the label, character for character.
    expect(button!.childNodes).toHaveLength(1);
    expect(button!.firstChild!.nodeType).toBe(Node.TEXT_NODE);
    expect(button!.textContent).toBe(label);
    // Nothing on the pill truncates, clips or transforms it.
    expect(button!.className).not.toMatch(/truncate|line-clamp|ellipsis|nowrap|overflow-hidden|uppercase|lowercase|capitalize/);
    expect(button!.className).toContain('tw:wrap-anywhere');
    act(() => press(button!));
    expect(onPress).toHaveBeenCalledExactlyOnceWith(label);
  });
});
