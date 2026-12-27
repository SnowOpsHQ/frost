// @vitest-environment jsdom
// Spec: specs/agent-panel.spec.ts (AGENT_PANEL_STORAGE_KEY), specs/agent-session.spec.ts (AgentState.approval,
// APPROVAL_ENABLE_DELAY_MS)
// Acceptance: specs/agent-panel.feature.md (agent-panel-swapped-approval-starts-disarmed,
// agent-panel-approval-opens-without-changing-the-preference, agent-panel-palette-requests-move-focus,
// agent-toggle-badge-and-focus, agent-header-titles-and-back, agent-waiting-replaces-the-message-box,
// agent-request-answered-from-every-view, agent-escape-used-inside-never-denies, agent-back-during-a-turn-focuses-stop,
// agent-focus-held-when-its-control-goes, agent-held-escape-denies-one-request, agent-held-key-presses-nothing-new,
// agent-focus-held-for-one-place)
import { act, createElement, Fragment } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { AGENT_PANEL_STORAGE_KEY, AGENT_POLISH_TEST_IDS, AGENT_VIEW_TITLES, AGENT_VIEWS, agentViewBack, agentViewHasComposer, type AgentView } from '@app/specs/agent-panel.spec';
import { AGENT_NOTICE_MESSAGES, APPROVAL_ENABLE_DELAY_MS, type AgentState } from '@app/specs/agent-session.spec';
import { SKILLS, approval, state as makeState } from './agent-fixtures';

// The panel's state comes from a stand-in for `useAgentState` that the test sets.
const current = vi.hoisted(() => ({ state: null as AgentState | null }));
const availability = vi.hoisted(() => ({ views: 'loaded' as 'loaded' | 'failed' | null }));
vi.mock('../components/agent/useAgentViews', async () => {
  const views = await import('../components/agent/agent-views');
  return { useAgentViews: () => availability.views === 'loaded' ? views : availability.views, prepareAgentViews: vi.fn() };
});
vi.mock('../hooks/useAgentState', () => ({
  useAgentState: () => current.state,
  useAgentSelection: (select: (state: AgentState | null) => unknown) => select(current.state),
}));
/** An action the test answers itself; every other one answers `true` at once. */
const actions = vi.hoisted(() => ({}) as Record<string, (...args: unknown[]) => Promise<unknown>>);
vi.mock('../agent-actions', () => ({
  agentActions: new Proxy({}, { get: (_target, name: string) => actions[name] ?? vi.fn(async () => true) }),
}));
vi.mock('../ipc', () => ({ ipc: {} }));
// A script's events aren't trusted: a step that presses Allow says its press is a person's.
const seam = vi.hoisted(() => ({ trusted: false }));
vi.mock('../trusted-event', () => ({ isTrustedEvent: () => seam.trusted }));
const { AgentPanel } = await import('../components/agent/AgentPanel');
const { AgentToggle } = await import('../components/agent/AgentToggle');
const { useWorkspaceDocks } = await import('../hooks/useWorkspaceDocks');
const { useAgentPanel } = await import('../components/agent/useAgentPanel');
const { requestAgentPanel } = await import('../agent-palette');

/** What `App.tsx` does: one `useAgentPanel` for the chrome row's toggle and the panel. */
function Harness() {
  const { agentDock, sidebarOpen, setSidebarOpen } = useWorkspaceDocks(undefined);
  const agent = useAgentPanel(agentDock);
  return createElement(Fragment, null,
    createElement('button', { 'data-testid': 'seo-open', 'aria-pressed': sidebarOpen, onClick: () => setSidebarOpen(true) }),
    createElement(AgentToggle, { agent }),
    createElement(AgentPanel, { tab: undefined, tabs: [], agent }));
}

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
const show = (state: AgentState | null) => {
  current.state = state;
  act(() => root.render(createElement(Harness)));
};
const byTestId = (id: string) => host.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const allowOnce = () => byTestId('agent-allow-once') as HTMLButtonElement;
/** Open: the panel is rendered and the row's toggle pressed. Collapsed: neither (the panel renders nothing). */
const isOpen = () => {
  const open = byTestId('agent-panel') !== null;
  expect(byTestId('agent-toggle')!.getAttribute('aria-pressed')).toBe(String(open));
  return open;
};
const click = (id: string) => act(() => byTestId(id)!.dispatchEvent(new MouseEvent('click', { bubbles: true })));

beforeEach(() => {
  vi.useFakeTimers();
  availability.views = 'loaded';
  window.localStorage.clear();
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  for (const name of Object.keys(actions)) delete actions[name];
  seam.trusted = false;
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
});

// specs/workspace-feedback.feature.md — cold-start-docks
test('agent-panel-starts-closed even with legacy open preference', () => {
  window.localStorage.setItem(AGENT_PANEL_STORAGE_KEY, '1');
  show(makeState());
  expect(isOpen()).toBe(false);
});

// specs/desktop-performance.feature.md — the built module is covered by agent-load.e2e.ts.
test('agent-views-late', () => {
  const state = makeState();
  availability.views = null;
  show(null);
  click('agent-toggle');
  expect(isOpen()).toBe(true);
  expect(byTestId('agent-input')).toBeNull();
  const elsewhere = byTestId('seo-open')!;
  elsewhere.focus();
  show(state);
  expect(byTestId('agent-chat')).not.toBeNull();
  expect(byTestId('agent-input')).not.toBeNull();
  expect(document.activeElement).toBe(elsewhere);
  availability.views = 'loaded';
  show(state);
  expect(byTestId('agent-input')).not.toBeNull();
  expect(document.activeElement).toBe(elsewhere);

  availability.views = null;
  show(state);
  click('agent-collapse');
  availability.views = 'loaded';
  show(state);
  expect(isOpen()).toBe(false);
  expect(document.activeElement).toBe(byTestId('agent-toggle'));

  availability.views = 'failed';
  show(makeState({ running: true, approval: { request: approval(), queued: 0 } }));
  expect(host.querySelector('[role="alert"]')?.textContent).toContain('couldn’t load');
  expect(byTestId('agent-deny')).not.toBeNull();
  expect(allowOnce().disabled).toBe(true);
  click('agent-collapse');
  expect(document.activeElement).toBe(byTestId('agent-toggle'));
});

// specs/desktop-performance.feature.md — agent-cancel-early-menu
test('agent-cancel-early-menu drops a request across a turn or an unavailable choice', () => {
  const state = makeState({ skills: SKILLS });
  availability.views = null;
  show(state);
  click('agent-toggle');
  for (const [id, changed] of [
    ['agent-model-menu', { ...state, running: true }],
    ['agent-effort-menu', { ...state, setup: { ...state.setup, reasoning: { effort: 'auto', levels: ['auto'] } } }],
    ['agent-skill-picker', { ...state, skills: [] }],
    ['agent-model-menu', { ...state, setup: { ...state.setup, allowedModels: [] } }],
  ] as const) {
    act(() => byTestId(id)!.focus());
    click(id);
    expect(byTestId(id)!.getAttribute('aria-busy')).toBe('true');
    show(changed);
    show(state);
    expect(byTestId(id)!.hasAttribute('aria-busy')).toBe(false);
  }
  availability.views = 'loaded';
  show(state);
  expect(document.querySelector('[role="menu"], [data-testid="agent-skill-search"]')).toBeNull();
});

test('agent-cancel-early-menu does not take focus from another control on failure', () => {
  const state = makeState();
  availability.views = null;
  show(state);
  click('agent-toggle');
  act(() => byTestId('agent-model-menu')!.focus());
  click('agent-model-menu');
  const elsewhere = byTestId('seo-open')!;
  act(() => elsewhere.focus());
  availability.views = 'failed';
  show(state);
  expect(document.activeElement).toBe(elsewhere);
});

// specs/desktop-performance.feature.md — agent-first-keystrokes
test('agent-first-keystrokes', () => {
  const state = makeState();
  const send = vi.fn(async () => 'started');
  actions.send = send;
  availability.views = null;
  show(state);
  click('agent-toggle');
  const input = byTestId('agent-input') as HTMLTextAreaElement;
  expect(input).toBe(document.activeElement);
  expect(byTestId('agent-chat')).not.toBeNull();
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(input, 'Check this page');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  const press = () => act(() => input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })));
  expect((byTestId('agent-send') as HTMLButtonElement).disabled).toBe(false);
  expect(send).not.toHaveBeenCalled();
  input.setSelectionRange(6, 10);
  availability.views = 'loaded';
  show(state);
  expect(byTestId('agent-input')).toBe(input);
  expect(document.activeElement).toBe(input);
  expect(input.value).toBe('Check this page');
  expect([input.selectionStart, input.selectionEnd]).toEqual([6, 10]);
  expect((byTestId('agent-send') as HTMLButtonElement).disabled).toBe(false);
  expect(send).not.toHaveBeenCalled();
  availability.views = 'failed';
  show(state);
  expect(byTestId('agent-input')).toBe(input);
  expect(input.value).toBe('Check this page');
  expect((byTestId('agent-send') as HTMLButtonElement).disabled).toBe(true);
  press();
  expect(send).not.toHaveBeenCalled();
});

// specs/desktop-performance.feature.md — agent-send-before-menus
test('agent-send-before-menus', async () => {
  const state = makeState();
  const send = vi.fn(async () => 'refused');
  actions.send = send;
  availability.views = null;
  show(state);
  click('agent-toggle');
  const input = byTestId('agent-input') as HTMLTextAreaElement;
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(input, 'Check the links');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await act(async () => {
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  });
  expect(send).toHaveBeenCalledTimes(1);
  expect(send).toHaveBeenCalledWith(state.active?.id ?? null, 'Check the links');
  availability.views = 'loaded';
  show(state);
  expect(send).toHaveBeenCalledTimes(1);
  expect(input.value).toBe('Check the links');
  expect(input.disabled).toBe(false);
});

test('agent-panel-swapped-approval-starts-disarmed', () => {
  window.localStorage.setItem(AGENT_PANEL_STORAGE_KEY, '1');
  show(makeState({ running: true, approval: { request: approval({ id: 'first' }), queued: 1 } }));
  act(() => vi.advanceTimersByTime(APPROVAL_ENABLE_DELAY_MS));
  expect(allowOnce().disabled).toBe(false);
  // The first is answered and the next takes its place: a new card, disarmed for a whole delay.
  show(makeState({ running: true, approval: { request: approval({ id: 'second', input: '{"url":"https://other.example.com/"}', origin: 'https://other.example.com' }), queued: 0 } }));
  expect(byTestId('agent-approval')!.dataset['approvalId']).toBe('second');
  expect(allowOnce().disabled).toBe(true);
  act(() => vi.advanceTimersByTime(APPROVAL_ENABLE_DELAY_MS - 1));
  expect(allowOnce().disabled).toBe(true);
  act(() => vi.advanceTimersByTime(1));
  expect(allowOnce().disabled).toBe(false);
});

test('agent-panel-approval-opens-without-changing-the-preference', () => {
  window.localStorage.setItem(AGENT_PANEL_STORAGE_KEY, '0');
  show(makeState());
  // Collapsed, the panel renders nothing in the row.
  expect(isOpen()).toBe(false);
  expect(host.querySelector('aside')).toBeNull();
  // A new approval opens the closed panel, showing the card; the toggle's badge goes with it.
  show(makeState({ running: true, approval: { request: approval(), queued: 0 } }));
  expect(isOpen()).toBe(true);
  expect(byTestId('agent-approval')).not.toBeNull();
  expect(byTestId('agent-toggle-badge')).toBeNull();
  click('agent-collapse');
  expect(isOpen()).toBe(false);
  expect(window.localStorage.getItem(AGENT_PANEL_STORAGE_KEY)).toBe('0');
  click('agent-toggle');
  expect(isOpen()).toBe(true);
  expect(window.localStorage.getItem(AGENT_PANEL_STORAGE_KEY)).toBe('0');
  click('agent-toggle');
  expect(isOpen()).toBe(false);
});

test('agent-panel-palette-requests-move-focus', () => {
  // The palette closes without restoring focus for these (`focus: 'handler'`): the panel must take it.
  const ask = (request: Parameters<typeof requestAgentPanel>[0]) => {
    (document.activeElement as HTMLElement | null)?.blur();
    expect(document.activeElement).toBe(document.body);
    act(() => requestAgentPanel(request));
  };
  window.localStorage.setItem(AGENT_PANEL_STORAGE_KEY, '0');
  show(makeState({ skills: [...SKILLS] }));
  // From collapsed: settings focuses the head's settings button, a skill run the composer.
  ask({ kind: 'settings' });
  expect(byTestId('agent-panel')!.dataset['view']).toBe('settings');
  expect(document.activeElement).toBe(byTestId('agent-settings-toggle'));
  // Already on settings: still moved there.
  ask({ kind: 'settings' });
  expect(document.activeElement).toBe(byTestId('agent-settings-toggle'));
  ask({ kind: 'run-skill', skillId: 'audit-this-page' });
  expect(byTestId('agent-panel')!.dataset['view']).toBe('chat');
  expect(document.activeElement).toBe(byTestId('agent-input'));
  // Already open on the chat: a skill run and a new chat still focus the composer.
  ask({ kind: 'run-skill', skillId: 'audit-this-page' });
  expect(document.activeElement).toBe(byTestId('agent-input'));
  ask({ kind: 'new-chat' });
  expect(document.activeElement).toBe(byTestId('agent-input'));
  // Collapsed, a skill run opens the panel on the composer.
  ask({ kind: 'toggle' });
  expect(isOpen()).toBe(false);
  ask({ kind: 'run-skill', skillId: 'audit-this-page' });
  expect(document.activeElement).toBe(byTestId('agent-input'));
  // A skill picked in the composer swaps the message field out: its picker takes focus instead.
  // (The Skill menu is a popover: its choices portal to the document's body.)
  act(() => void byTestId('agent-skill-picker')!.dispatchEvent(new MouseEvent('click', { bubbles: true })));
  act(() => void document.querySelector<HTMLElement>('[data-testid="agent-skill-option"][data-skill="rewrite-title-meta"]')!.dispatchEvent(new MouseEvent('click', { bubbles: true })));
  expect(byTestId('agent-input')).toBeNull();
  ask({ kind: 'run-skill', skillId: 'audit-this-page' });
  expect(document.activeElement).toBe(byTestId('agent-skill-picker'));
  // The run disables the picker, which drops its focus (jsdom keeps it, so it is dropped here); back
  // from the turn, the picker takes focus again.
  (document.activeElement as HTMLElement | null)?.blur();
  show(makeState({ skills: [...SKILLS], running: true }));
  expect((byTestId('agent-skill-picker') as HTMLButtonElement).disabled).toBe(true);
  expect(document.activeElement).toBe(document.body);
  show(makeState({ skills: [...SKILLS] }));
  expect(document.activeElement).toBe(byTestId('agent-skill-picker'));
  ask({ kind: 'new-chat' });
  expect(document.activeElement).toBe(byTestId('agent-skill-picker'));
});

test('agent-refusal-comes-into-view', () => {
  // In a low panel the foot scrolls: each new refusal is brought into view, where the focus stays as it is.
  const seen: (string | undefined)[] = [];
  const original = Element.prototype.scrollIntoView;
  Element.prototype.scrollIntoView = function (this: HTMLElement) {
    seen.push(this.dataset['testid']);
  };
  try {
    const refusal = (seq: number) => ({ kind: 'page-changed', message: AGENT_NOTICE_MESSAGES['page-changed'], seq }) as const;
    show(makeState({ skills: [...SKILLS] }));
    if (!isOpen()) click('agent-toggle');
    byTestId('agent-input')!.focus();
    seen.length = 0;
    show(makeState({ skills: [...SKILLS], notice: refusal(4) }));
    expect(seen).toEqual(['agent-notice']);
    // Any other state leaves the scrolling alone; the same refusal again is a new one.
    show(makeState({ skills: [...SKILLS], notice: refusal(4), running: true }));
    expect(seen).toHaveLength(1);
    show(makeState({ skills: [...SKILLS], notice: refusal(5) }));
    expect(seen).toEqual(['agent-notice', 'agent-notice']);
    expect(document.activeElement).toBe(byTestId('agent-input'));
  } finally {
    Element.prototype.scrollIntoView = original;
  }
});

test('agent-refusal-shows-beside-the-composer-in-every-view', () => {
  const notice = { kind: 'setup-needed', message: AGENT_NOTICE_MESSAGES['setup-needed'], seq: 4 } as const;
  show(makeState({ skills: [...SKILLS] }));
  if (!isOpen()) click('agent-toggle');
  const foot = () => host.querySelector<HTMLElement>('.agent-foot')!;
  const beside = () => foot().querySelector<HTMLElement>('[data-testid="agent-notice"]');
  const views: [view: AgentView, open: () => void][] = [
    ['chat', () => undefined],
    ['chats', () => click('agent-chats-toggle')],
    ['settings', () => click('agent-settings-toggle')],
    ['skills', () => click('agent-open-skills')],
  ];
  for (const [view, openView] of views) {
    show(makeState({ skills: [...SKILLS] }));
    openView();
    expect(byTestId('agent-panel')!.dataset['view']).toBe(view);
    expect(beside()).toBeNull();
    show(makeState({ skills: [...SKILLS], notice }));
    expect(beside()!.textContent, view).toContain(AGENT_NOTICE_MESSAGES['setup-needed']);
    expect(beside()!.getAttribute('role')).toBe('status');
    expect(host.querySelectorAll('[data-testid="agent-notice"]')).toHaveLength(1);
    // It shows where the message box does; in Agent settings and its pages, with the line that has Stop, and with
    // no link to where the person is already.
    expect(foot().hidden, view).toBe(!agentViewHasComposer(view));
    expect(beside()!.querySelector('.agent-link') !== null, view).toBe(agentViewHasComposer(view));
    show(makeState({ skills: [...SKILLS], notice, running: true, approval: { request: approval(), queued: 0 } }));
    expect(foot().hidden, view).toBe(false);
    expect(byTestId(AGENT_POLISH_TEST_IDS.waiting)).not.toBeNull();
    expect(beside(), view).not.toBeNull();
  }
  // Back in the chat it is still there. Dismissed: gone in every view, and the focus goes to the composer; the next
  // refusal shows.
  show(makeState({ skills: [...SKILLS], notice }));
  click('agent-settings-toggle');
  click('agent-settings-toggle');
  expect(foot().hidden).toBe(false);
  act(() => beside()!.querySelector<HTMLElement>('[aria-label="Dismiss"]')!.click());
  expect(beside()).toBeNull();
  expect(document.activeElement).toBe(byTestId('agent-input'));
  click('agent-chats-toggle');
  expect(beside()).toBeNull();
  show(makeState({ skills: [...SKILLS], notice: { ...notice, seq: 5 } }));
  expect(beside()).not.toBeNull();
});

test('agent-toggle-badge-and-focus', () => {
  window.localStorage.setItem(AGENT_PANEL_STORAGE_KEY, '0');
  show(makeState());
  const toggle = () => byTestId('agent-toggle') as HTMLButtonElement;
  const badge = () => byTestId('agent-toggle-badge')?.dataset['badge'] ?? null;
  // The row's toggle: named, its title saying what a click does, no badge while nothing runs.
  expect(toggle().getAttribute('aria-label')).toBe('AI agent');
  expect(toggle().title).toBe('Open the AI agent');
  expect(badge()).toBeNull();
  // Collapsed, it carries the badge: a turn running, then an approval waiting over it (which opens the panel).
  show(makeState({ running: true }));
  expect(isOpen()).toBe(false);
  expect(badge()).toBe('running');
  expect(byTestId('agent-toggle-badge')!.getAttribute('aria-hidden')).toBe('true');
  // Open, no badge (the turn shows in the panel).
  click('agent-toggle');
  expect(isOpen()).toBe(true);
  expect(badge()).toBeNull();
  click('agent-collapse');
  // The turn over (the composer can take focus again): opening from the toggle focuses the composer,
  // and the title says collapse.
  show(makeState());
  expect(badge()).toBeNull();
  toggle().focus();
  click('agent-toggle');
  expect(isOpen()).toBe(true);
  expect(document.activeElement).toBe(byTestId('agent-input'));
  expect(toggle().title).toBe('Collapse the AI agent');
  // Collapsing from the header's Collapse moves focus to the row's toggle.
  byTestId('agent-collapse')!.focus();
  click('agent-collapse');
  expect(isOpen()).toBe(false);
  expect(document.activeElement).toBe(toggle());
  // From the toggle itself, open then collapse: focus ends on the toggle.
  click('agent-toggle');
  expect(document.activeElement).toBe(byTestId('agent-input'));
  click('agent-toggle');
  expect(isOpen()).toBe(false);
  expect(document.activeElement).toBe(toggle());
  // Left on Agent settings (no message box there), it opens on the chat again, focus in the composer.
  click('agent-toggle');
  click('agent-settings-toggle');
  click('agent-toggle');
  click('agent-toggle');
  expect(isOpen()).toBe(true);
  expect(byTestId('agent-panel')!.dataset['view']).toBe('chat');
  expect(document.activeElement).toBe(byTestId('agent-input'));
  click('agent-settings-toggle');
  click('agent-toggle');
  expect(document.activeElement).toBe(toggle());
  // The palette's toggle: open on the composer, collapsed on the row's toggle.
  (document.activeElement as HTMLElement | null)?.blur();
  act(() => requestAgentPanel({ kind: 'toggle' }));
  expect(document.activeElement).toBe(byTestId('agent-input'));
  act(() => requestAgentPanel({ kind: 'toggle' }));
  expect(isOpen()).toBe(false);
  expect(document.activeElement).toBe(toggle());
  // An approval opens it without moving focus, and the badge (an approval, most urgent) shows once collapsed again.
  show(makeState({ running: true, approval: { request: approval({ id: 'a1' }), queued: 0 } }));
  expect(isOpen()).toBe(true);
  expect(document.activeElement).toBe(toggle());
  click('agent-collapse');
  expect(badge()).toBe('approval');
});

test('agent-reopened-with-a-request-focuses-the-card', () => {
  show(makeState());
  const toggle = () => byTestId('agent-toggle') as HTMLButtonElement;
  toggle().focus();
  // Opened by the request itself: focus stays where it was.
  show(makeState({ running: true, approval: { request: approval(), queued: 0 } }));
  expect(isOpen()).toBe(true);
  expect(document.activeElement).toBe(toggle());
  act(() => void vi.advanceTimersByTime(APPROVAL_ENABLE_DELAY_MS));
  click('agent-collapse');
  expect(document.activeElement).toBe(toggle());
  // Reopened by the user: there is no message box, so the card takes focus (Escape denies), never a button, and it arms afresh.
  click('agent-toggle');
  expect(isOpen()).toBe(true);
  expect(document.activeElement).toBe(byTestId('agent-approval'));
  expect(allowOnce().disabled).toBe(true);
  // Also when it was left on a view without the message box.
  click('agent-settings-toggle');
  click('agent-toggle');
  click('agent-toggle');
  expect(byTestId('agent-panel')!.dataset['view']).toBe('chat');
  expect(document.activeElement).toBe(byTestId('agent-approval'));
});

test('agent-header-toggles-move-focus', () => {
  show(makeState());
  click('agent-toggle');
  const view = () => byTestId('agent-panel')!.dataset['view'];
  for (const [toggle, to] of [['agent-chats-toggle', 'chats'], ['agent-settings-toggle', 'settings']] as const) {
    // By keyboard: focus is on the toggle when it is pressed.
    act(() => byTestId(toggle)!.focus());
    click(toggle);
    expect(view()).toBe(to);
    expect(document.activeElement, `${toggle}, in`).toBe(byTestId(AGENT_POLISH_TEST_IDS.back));
    act(() => byTestId(toggle)!.focus());
    click(toggle);
    expect(view()).toBe('chat');
    expect(document.activeElement, `${toggle}, back`).toBe(byTestId('agent-input'));
  }
  // From one straight to the other.
  click('agent-chats-toggle');
  act(() => byTestId('agent-settings-toggle')!.focus());
  click('agent-settings-toggle');
  expect(document.activeElement).toBe(byTestId(AGENT_POLISH_TEST_IDS.back));
});

test('agent-header-titles-and-back', () => {
  const chat = { id: '00000000-0000-4000-8000-000000000001', title: '<b>Shop</b> audit', tabId: 1, messages: [], truncated: false, running: false, error: null, chatgptError: null, usage: null, contextTokens: null, contextWindow: null, modelId: null, attachments: [] };
  show(makeState());
  click('agent-toggle');
  const title = () => byTestId(AGENT_POLISH_TEST_IDS.headTitle)!;
  const view = () => byTestId('agent-panel')!.dataset['view'];
  const back = () => byTestId(AGENT_POLISH_TEST_IDS.back);
  const foot = () => host.querySelector<HTMLElement>('.agent-foot')!;
  // The chat: its name as the title (as text), which opens the list; no way back.
  expect(title().textContent).toBe('New chat');
  show(makeState({ active: chat }));
  expect(title().textContent).toBe('<b>Shop</b> audit');
  expect(title().querySelector('b')).toBeNull();
  expect(back()).toBeNull();
  // An unnamed chat's title is not a second "New chat": it says what it does, its words kept in its name.
  show(makeState());
  const named = [...host.querySelectorAll('.agent-head button')].map((button) => button.getAttribute('aria-label') ?? button.textContent);
  expect(named).toContain('Switch chat, New chat');
  expect(named.filter((name) => name === 'New chat')).toHaveLength(1);
  show(makeState({ active: chat }));
  expect(byTestId(AGENT_POLISH_TEST_IDS.switchChat)!.getAttribute('aria-label')).toBe('Switch chat, <b>Shop</b> audit');
  // Something typed stays in the box while it steps aside.
  const input = byTestId('agent-input') as HTMLTextAreaElement;
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(input, 'half a thought');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  click(AGENT_POLISH_TEST_IDS.switchChat);
  expect(view()).toBe('chats');
  expect(document.activeElement).toBe(back());
  // Every other view: its own title, a back arrow to where it belongs, the same tools in the same places.
  const tools = ['agent-new-chat', 'agent-chats-toggle', 'agent-settings-toggle', 'agent-collapse'];
  const at = (next: AgentView) => {
    expect(view()).toBe(next);
    expect(title().tagName).toBe('H2');
    expect(title().textContent).toBe(AGENT_VIEW_TITLES[next as Exclude<AgentView, 'chat'>]);
    expect(foot().hidden).toBe(!agentViewHasComposer(next));
    expect([...host.querySelectorAll<HTMLElement>('.agent-head button')].map((button) => button.dataset['testid'])).toEqual([AGENT_POLISH_TEST_IDS.back, ...tools]);
  };
  at('chats');
  click(AGENT_POLISH_TEST_IDS.back);
  expect(view()).toBe('chat');
  expect(document.activeElement).toBe(byTestId('agent-input'));
  click('agent-settings-toggle');
  at('settings');
  for (const page of AGENT_VIEWS.filter((name) => agentViewBack(name) === 'settings')) {
    // The model's page opens from the drawn route, the others from their rows.
    click(page === 'route' ? AGENT_POLISH_TEST_IDS.modelAction : AGENT_POLISH_TEST_IDS.openPage + page);
    at(page);
    expect(document.activeElement).toBe(back());
    click(AGENT_POLISH_TEST_IDS.back);
    at('settings');
  }
  click(AGENT_POLISH_TEST_IDS.back);
  expect(view()).toBe('chat');
  expect((byTestId('agent-input') as HTMLTextAreaElement).value).toBe('half a thought');
  // New chat, from anywhere, lands in the chat's message box.
  click('agent-settings-toggle');
  click('agent-new-chat');
  expect(view()).toBe('chat');
  expect(document.activeElement).toBe(byTestId('agent-input'));
});

test('agent-waiting-replaces-the-message-box', () => {
  const chat = { id: approval().chatId, title: 'Chat', running: true, archived: false, tabId: 1, updatedAt: 1 };
  show(makeState());
  click('agent-toggle');
  const input = byTestId('agent-input') as HTMLTextAreaElement;
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(input, 'next question');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  show(makeState({ running: true, chats: [chat], approval: { request: approval(), queued: 0 } }));
  const waiting = byTestId(AGENT_POLISH_TEST_IDS.waiting)!;
  expect(byTestId('agent-composer')).toBeNull();
  expect((waiting.querySelector('[data-testid="agent-stop"]') as HTMLButtonElement).disabled).toBe(false);
  // Leaving the chat leaves the request in view.
  click('agent-settings-toggle');
  expect(byTestId('agent-approval')).not.toBeNull();
  click('agent-settings-toggle');
  // Answered: the box is back with what was typed.
  show(makeState());
  expect(byTestId(AGENT_POLISH_TEST_IDS.waiting)).toBeNull();
  expect((byTestId('agent-input') as HTMLTextAreaElement).value).toBe('next question');
});

const CHAT_A = { id: approval().chatId, title: 'Asking', running: true, archived: false, tabId: 1, updatedAt: 2 };
const MCP_SERVER: AgentState['mcp']['servers'][number] = { id: 'local', name: 'Local', transport: 'stdio', target: 'node server.js', enabled: true, status: 'stopped', sandbox: 'none', sandboxNote: '', allowNetwork: false, readPaths: [], envNames: [], hasToken: false, toolCount: 0, lastError: null };
const CHAT_B = { id: '00000000-0000-4000-8000-00000000000b', title: 'Other', running: false, archived: false, tabId: 1, updatedAt: 1 };
const keyDown = (el: Element, init: KeyboardEventInit) => {
  const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
  act(() => void el.dispatchEvent(event));
  return event;
};
/** Waits for what the panel does after a change to its DOM (a microtask). */
const settle = () => act(async () => undefined);
/** Shows a request that waits, and what the panel answers main with. */
const showRequest = () => {
  const answers: unknown[][] = [];
  actions['answerApproval'] = (...args) => {
    answers.push(args);
    return new Promise(() => undefined);
  };
  let count = 0;
  const next = () => {
    count += 1;
    answers.length = 0;
    show(makeState({ running: true, chats: [CHAT_A, CHAT_B], skills: [...SKILLS], approval: { request: approval({ id: `r${count}` }), queued: 0 } }));
    return `r${count}`;
  };
  return { answers, next };
};

test('agent-request-answered-from-every-view', () => {
  const { answers, next } = showRequest();
  next();
  // Each view by its own way in, from the chat.
  const ways: Partial<Record<AgentView, readonly string[]>> = { chat: [], chats: ['agent-chats-toggle'], settings: ['agent-settings-toggle'] };
  for (const view of AGENT_VIEWS) {
    const id = next();
    for (const step of ways[view] ?? ['agent-settings-toggle', view === 'route' ? AGENT_POLISH_TEST_IDS.modelAction : AGENT_POLISH_TEST_IDS.openPage + view]) click(step);
    expect(byTestId('agent-panel')!.dataset['view']).toBe(view);
    // Stop is there and works.
    expect(host.querySelector<HTMLElement>('.agent-foot')!.hidden, view).toBe(false);
    expect((byTestId('agent-stop') as HTMLButtonElement).disabled, view).toBe(false);
    // Focus is on the view's Back (on the card in the chat): Escape answers from there, and from Stop, once.
    expect(document.activeElement).toBe(view === 'chat' ? byTestId('agent-approval') : byTestId(AGENT_POLISH_TEST_IDS.back));
    expect(keyDown(document.activeElement!, { key: 'Escape' }).defaultPrevented, view).toBe(true);
    expect(answers, view).toEqual([[id, 'deny']]);
    keyDown(byTestId('agent-stop')!, { key: 'Escape' });
    expect(answers, view).toHaveLength(1);
    if (view !== 'chat') click('agent-chats-toggle');
    if (view !== 'chat' && byTestId('agent-panel')!.dataset['view'] === 'chats') click('agent-chats-toggle');
  }
  // No request: Escape is nobody's.
  show(makeState());
  click('agent-settings-toggle');
  expect(host.querySelector<HTMLElement>('.agent-foot')!.hidden).toBe(true);
  expect(keyDown(byTestId(AGENT_POLISH_TEST_IDS.back)!, { key: 'Escape' }).defaultPrevented).toBe(false);
});

test('agent-escape-used-inside-never-denies', async () => {
  const { answers, next } = showRequest();
  const id = next();
  click('agent-chats-toggle');
  const more = () => host.querySelector<HTMLElement>(`[data-testid="${AGENT_POLISH_TEST_IDS.chatMore}"]`)!;
  const popup = () => document.querySelector<HTMLElement>('[role="menu"]');
  const openMenu = async () => {
    act(() => more().focus());
    click(AGENT_POLISH_TEST_IDS.chatMore);
    await act(async () => vi.advanceTimersByTime(50));
    expect(popup()).not.toBeNull();
  };
  // A row's menu, with focus in it, on its button, and elsewhere in the panel.
  for (const from of [() => popup()!, more, () => byTestId(AGENT_POLISH_TEST_IDS.back)!]) {
    await openMenu();
    keyDown(from(), { key: 'Escape' });
    await act(async () => vi.advanceTimersByTime(50));
    expect(popup()).toBeNull();
    expect(answers).toEqual([]);
  }
  // The rename field.
  await openMenu();
  act(() => void popup()!.querySelector('[data-testid="agent-chat-rename"]')!.dispatchEvent(new MouseEvent('click', { bubbles: true })));
  await act(async () => vi.advanceTimersByTime(50));
  keyDown(byTestId('agent-chat-rename-input')!, { key: 'Escape' });
  expect(byTestId('agent-chat-rename-input')).toBeNull();
  // Anything else that says it used it.
  const back = byTestId(AGENT_POLISH_TEST_IDS.back)!;
  back.addEventListener('keydown', (event) => event.preventDefault(), { once: true });
  keyDown(back, { key: 'Escape' });
  // The same Escape held on after it closed something, and one an input method takes.
  keyDown(byTestId(AGENT_POLISH_TEST_IDS.back)!, { key: 'Escape', repeat: true });
  const search = byTestId('agent-chats-search') as HTMLInputElement;
  keyDown(search, { key: 'Escape', isComposing: true });
  // A search with words in it: the browser clears them.
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(search, 'tea');
    search.dispatchEvent(new Event('input', { bubbles: true }));
  });
  expect(keyDown(search, { key: 'Escape' }).defaultPrevented).toBe(false);
  expect(answers).toEqual([]);
  // Nothing left in it to clear: it denies.
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(search, '');
    search.dispatchEvent(new Event('input', { bubbles: true }));
  });
  keyDown(search, { key: 'Escape' });
  expect(answers).toEqual([[id, 'deny']]);
});

test('agent-back-during-a-turn-focuses-stop', async () => {
  show(makeState());
  click('agent-toggle');
  click('agent-settings-toggle');
  show(makeState({ running: true, chats: [CHAT_A] }));
  click(AGENT_POLISH_TEST_IDS.back);
  expect(byTestId('agent-panel')!.dataset['view']).toBe('chat');
  expect((byTestId('agent-input') as HTMLTextAreaElement).disabled).toBe(true);
  expect(document.activeElement).toBe(byTestId('agent-stop'));
  // The Enter that pressed Back, still held, doesn't press Stop; a new one does.
  expect(keyDown(byTestId('agent-stop')!, { key: 'Enter', repeat: true }).defaultPrevented).toBe(true);
  expect(keyDown(byTestId('agent-stop')!, { key: 'Enter' }).defaultPrevented).toBe(false);
  // Opened on a running turn from the chrome row too.
  click('agent-toggle');
  click('agent-toggle');
  expect(document.activeElement).toBe(byTestId('agent-stop'));
  // The turn over, the message box is back in Stop's place, and has focus.
  show(makeState());
  await settle();
  expect(document.activeElement).toBe(byTestId('agent-input'));
});

// specs/agent-panel.feature.md — agent-focus-transfer-while-disabled
test('agent-focus-transfer-while-disabled', async () => {
  show(makeState());
  click('agent-toggle');
  const button = byTestId('agent-collapse') as HTMLButtonElement;
  const toggle = byTestId('agent-toggle')!;
  act(() => button.focus());
  button.disabled = true;
  // Some focus transitions run before the disabled element blurs.
  expect(document.activeElement).toBe(button);
  await settle();
  const box = document.activeElement!;
  expect(box.hasAttribute('data-focus-held')).toBe(true);
  expect(box.contains(button)).toBe(true);
  expect(box.getAttribute('tabindex')).toBe('-1');
  act(() => toggle.focus());
  button.disabled = false;
  await settle();
  expect(box.hasAttribute('data-focus-held')).toBe(false);
  expect(document.activeElement).toBe(toggle);
});

test('agent-focus-held-when-its-control-goes', async () => {
  const held = () => document.activeElement as HTMLElement;
  /** Focus is on what held the control: inside the panel, on no control, and not left behind in the Tab order. */
  const expectHeld = async (what: string) => {
    await settle();
    expect(byTestId('agent-panel')!.contains(held()), what).toBe(true);
    expect(held().matches('button, input, select, textarea, a'), what).toBe(false);
    expect(held().tabIndex, what).toBe(-1);
  };
  let answer: (value: unknown) => void = () => undefined;
  const later = () => new Promise((resolve) => (answer = resolve));

  // A message sent: the field is disabled for the turn, and has focus again after it.
  const idle = { chats: [{ ...CHAT_A, running: false }, CHAT_B] };
  actions['send'] = later;
  show(makeState(idle));
  click('agent-toggle');
  const input = byTestId('agent-input') as HTMLTextAreaElement;
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(input, 'hello');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  keyDown(input, { key: 'Enter' });
  await expectHeld('sent');
  show(makeState({ chats: [CHAT_A, CHAT_B], running: true }));
  await act(async () => answer('started'));
  await expectHeld('running');
  show(makeState(idle));
  await settle();
  expect(held()).toBe(input);
  expect(host.querySelectorAll('[data-focus-held]')).toHaveLength(0);

  // Stop pressed: disabled until the turn is over, then the message box has focus.
  actions['stop'] = later;
  show(makeState({ chats: [CHAT_A, CHAT_B], running: true }));
  act(() => byTestId('agent-stop')!.focus());
  click('agent-stop');
  await expectHeld('stopping');
  show(makeState(idle));
  await settle();
  expect(held()).toBe(byTestId('agent-input'));

  // An export under way disables its button, which has focus again after it.
  actions['exportChat'] = later;
  show(makeState({ ...idle, active: { ...CHAT_B, messages: [], truncated: false, error: null, chatgptError: null, usage: null, contextTokens: null, contextWindow: null, modelId: null, attachments: [] } }));
  click('agent-chats-toggle');
  click('agent-chat-export-toggle');
  expect(held()).toBe(byTestId('agent-export-markdown'));
  act(() => byTestId('agent-export-json')!.focus());
  click('agent-export-json');
  await expectHeld('exporting');
  await act(async () => answer('saved'));
  await settle();
  expect(held()).toBe(byTestId('agent-export-json'));

  // The focused chat's row goes.
  act(() => byTestId('agent-chat-delete')!.focus());
  show(makeState({ chats: [idle.chats[0]!] }));
  await expectHeld('deleted');
  // And the list with it.
  show(makeState());
  await expectHeld('no chats');

  // A menu open when its button goes: a row deleted from its menu, and a turn that starts under the model menu.
  const wait = () => act(async () => vi.advanceTimersByTime(50));
  const openMenu = async (id: string) => {
    act(() => byTestId(id)!.focus());
    click(id);
    await wait();
    const menu = document.querySelector<HTMLElement>('[role="menu"]')!;
    act(() => menu.focus());
    return menu;
  };
  show(makeState({ chats: [idle.chats[0]!, CHAT_B] }));
  const menu = await openMenu(AGENT_POLISH_TEST_IDS.chatMore);
  act(() => void menu.querySelector('[data-testid="agent-chat-delete"]')!.dispatchEvent(new MouseEvent('click', { bubbles: true })));
  show(makeState({ chats: [CHAT_B] }));
  await wait();
  await expectHeld('deleted from its menu');
  click('agent-chats-toggle');
  await openMenu('agent-model-menu');
  show(makeState({ chats: [CHAT_A], running: true }));
  await wait();
  expect(document.querySelector('[role="menu"]')).toBeNull();
  await expectHeld('a turn under the model menu');
  show(makeState(idle));
  await settle();
  click('agent-chats-toggle');

  // As a browser does it, the menu is removed some frames after its button is disabled.
  const button = byTestId('agent-collapse') as HTMLButtonElement;
  const popup = document.createElement('div');
  popup.dataset['slot'] = 'dropdown-menu-content';
  popup.tabIndex = -1;
  document.body.append(popup);
  act(() => button.focus());
  act(() => popup.focus());
  button.disabled = true;
  await settle();
  expect(held()).toBe(popup);
  popup.remove();
  await expectHeld('a menu gone after its button');
  button.disabled = false;
  await settle();
  expect(held()).toBe(button);

  // Focus the user took elsewhere, or let go of, is left alone.
  act(() => byTestId('agent-collapse')!.focus());
  show(makeState({ chats: [idle.chats[0]!] }));
  await settle();
  expect(held()).toBe(byTestId('agent-collapse'));
  act(() => byTestId('agent-chats-search')!.focus());
  act(() => byTestId('agent-chats-search')!.blur());
  await settle();
  show(makeState());
  await settle();
  expect(held()).toBe(document.body);
});

test('agent-held-escape-denies-one-request', async () => {
  const { answers, next } = showRequest();
  // The request opens the collapsed panel, and its card has focus: an Escape there denies, and focus stays in the panel.
  expect(document.activeElement).toBe(document.body);
  const first = next();
  const card = () => byTestId('agent-approval')!;
  expect(document.activeElement).toBe(card());
  expect(keyDown(card(), { key: 'Escape' }).defaultPrevented).toBe(true);
  expect(answers).toEqual([[first, 'deny']]);
  show(makeState({ running: true, chats: [CHAT_A] }));
  await settle();
  expect(byTestId('agent-panel')!.contains(document.activeElement)).toBe(true);
  show(makeState());
  await settle();
  expect(document.activeElement).toBe(byTestId('agent-input'));
  // Held on Back in Agent settings while one request follows another: only the one that was there is denied.
  const second = next();
  click('agent-settings-toggle');
  const back = byTestId(AGENT_POLISH_TEST_IDS.back)!;
  keyDown(back, { key: 'Escape' });
  expect(answers).toEqual([[second, 'deny']]);
  const third = next();
  expect(document.activeElement).toBe(card());
  for (const on of [card(), byTestId('agent-deny')!, back]) keyDown(on, { key: 'Escape', repeat: true });
  expect(answers).toEqual([]);
  // Pressed again, it denies that one: disarmed, armed, and with an Allow on its way.
  keyDown(card(), { key: 'Escape' });
  expect(answers).toEqual([[third, 'deny']]);
  const fourth = next();
  act(() => void vi.advanceTimersByTime(APPROVAL_ENABLE_DELAY_MS));
  seam.trusted = true;
  click('agent-allow-once');
  expect(answers).toEqual([[fourth, 'allow-once']]);
  keyDown(card(), { key: 'Escape' });
  expect(answers).toEqual([
    [fourth, 'allow-once'],
    [fourth, 'deny'],
  ]);
});

test('agent-held-key-presses-nothing-new', () => {
  const sent = vi.fn(async () => 'started');
  actions['send'] = sent;
  const held = (el: Element, key: string) => keyDown(el, { key, repeat: true }).defaultPrevented;
  show(makeState({ chats: [CHAT_B], mcp: { available: true, servers: [MCP_SERVER] } }));
  click('agent-toggle');
  const input = byTestId('agent-input') as HTMLTextAreaElement;
  // Typed where it went down, a key repeats.
  for (const key of ['Enter', ' ']) {
    keyDown(input, { key, shiftKey: true });
    expect(keyDown(input, { key, shiftKey: true, repeat: true }).defaultPrevented, key).toBe(false);
  }
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(input, 'half a thought');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  // Held on a button that takes focus elsewhere: it doesn't press Back, nor send what was typed.
  const settings = byTestId('agent-settings-toggle')!;
  act(() => settings.focus());
  keyDown(settings, { key: 'Enter' });
  click('agent-settings-toggle');
  const back = byTestId(AGENT_POLISH_TEST_IDS.back)!;
  expect(document.activeElement).toBe(back);
  expect(held(back, 'Enter')).toBe(true);
  keyDown(back, { key: 'Enter' });
  click(AGENT_POLISH_TEST_IDS.back);
  expect(document.activeElement).toBe(input);
  expect(held(input, 'Enter')).toBe(true);
  expect(sent).not.toHaveBeenCalled();
  // "Delete…" becomes "Delete it" in its place.
  click('agent-settings-toggle');
  click(AGENT_POLISH_TEST_IDS.openPage + 'mcp');
  act(() => byTestId('agent-mcp-delete')!.focus());
  keyDown(byTestId('agent-mcp-delete')!, { key: 'Enter' });
  click('agent-mcp-delete');
  expect(held(byTestId('agent-mcp-delete-confirm')!, 'Enter')).toBe(true);
  // Space held on Back, and Back clicked, during a turn: neither key presses Stop.
  show(makeState({ chats: [CHAT_A], running: true }));
  act(() => byTestId(AGENT_POLISH_TEST_IDS.back)!.focus());
  keyDown(byTestId(AGENT_POLISH_TEST_IDS.back)!, { key: ' ' });
  click(AGENT_POLISH_TEST_IDS.back);
  click(AGENT_POLISH_TEST_IDS.back);
  const stop = byTestId('agent-stop')!;
  expect(document.activeElement).toBe(stop);
  for (const key of [' ', 'Enter']) {
    expect(held(stop, key), key).toBe(true);
    expect(keyDown(stop, { key }).defaultPrevented, key).toBe(false);
  }
  // The request's answers have their own rule.
  showRequest().next();
  expect(held(allowOnce(), 'Enter')).toBe(false);
});

test('agent-focus-held-for-one-place', async () => {
  const ANSWERS: ((value: unknown) => void)[] = [];
  const later = () => new Promise((resolve) => ANSWERS.push(resolve));
  actions['exportChat'] = later;
  actions['renameChat'] = later;
  const open = async (chat: number, action: string) => {
    const more = host.querySelectorAll<HTMLElement>(`[data-testid="${AGENT_POLISH_TEST_IDS.chatMore}"]`)[chat]!;
    act(() => more.focus());
    act(() => void more.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    await act(async () => vi.advanceTimersByTime(50));
    act(() => void document.querySelector(`[role="menu"] [data-testid="${action}"]`)!.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    await act(async () => vi.advanceTimersByTime(50));
  };
  const chats = [CHAT_A, CHAT_B];
  show(makeState({ chats, running: true }));
  click('agent-toggle');
  click('agent-chats-toggle');
  // One chat's rename and another's export are on their way, during a turn.
  await open(0, 'agent-chat-rename');
  keyDown(byTestId('agent-chat-rename-input')!, { key: 'Enter' });
  await open(1, 'agent-chat-export-toggle');
  const markdown = byTestId('agent-export-markdown')!;
  expect(document.activeElement).toBe(markdown);
  click('agent-export-markdown');
  await settle();
  const box = document.activeElement!;
  expect(box.hasAttribute('data-focus-held')).toBe(true);
  // The turn ends, and the rename is answered: neither takes the focus held for the export.
  show(makeState({ chats: [{ ...CHAT_A, running: false }, CHAT_B] }));
  await settle();
  expect(document.activeElement).toBe(box);
  await act(async () => ANSWERS[0]!(true));
  await settle();
  expect(byTestId('agent-chat-rename-input')).toBeNull();
  expect(document.activeElement).toBe(box);
  await act(async () => ANSWERS[1]!('saved'));
  await settle();
  expect(document.activeElement).toBe(markdown);

  // A row that moves in the list keeps focus: a browser drops it from an element that is put elsewhere.
  const other = { ...CHAT_B, id: '00000000-0000-4000-8000-00000000000c', title: 'Third', updatedAt: 0 };
  show(makeState({ chats: [CHAT_A, CHAT_B, other] }));
  const list = markdown.closest('ul')!;
  act(() => {
    const row = markdown.closest('li')!;
    list.prepend(row);
    expect(document.activeElement).toBe(document.body);
  });
  await settle();
  expect(document.activeElement).toBe(markdown);
});

// specs/workspace-layout.feature.md
test('a-closed-panel-forgets-focus', () => {
  vi.stubGlobal('innerWidth', 664);
  const chrome = vi.spyOn(document, 'hasFocus').mockReturnValue(true);
  try {
    show(makeState());
    click('agent-toggle');
    byTestId('agent-resize')!.focus();
    expect(document.activeElement).toBe(byTestId('agent-resize'));
    click('agent-collapse');
    expect(document.activeElement).toBe(byTestId('agent-toggle'));
    show(makeState({ running: true, approval: { request: approval(), queued: 0 } }));
    expect(byTestId('agent-approval')).not.toBeNull();
    expect(document.activeElement).toBe(byTestId('agent-toggle'));
    byTestId('agent-toggle')!.blur();
    expect(document.activeElement).toBe(document.body);
    click('seo-open');
    expect(byTestId('agent-panel')!.hidden).toBe(true);
    expect(document.activeElement).toBe(document.body);
  } finally {
    chrome.mockRestore();
    vi.unstubAllGlobals();
  }
});

// specs/margin.feature.md
test('margin-lends-room-to-agent keeps a reopened SEO Sheet through approvals and palette actions', () => {
  vi.stubGlobal('innerWidth', 1100);
  try {
    show(makeState());
    const seo = byTestId('seo-open')!;
    click('seo-open');
    click('agent-toggle');
    expect(seo.getAttribute('aria-pressed')).toBe('false');
    click('seo-open');
    expect(seo.getAttribute('aria-pressed')).toBe('true');
    expect(byTestId('agent-panel')!.hidden).toBe(false);
    seo.focus();
    show(makeState({ running: true, approval: { request: approval(), queued: 0 } }));
    expect(byTestId('agent-approval')).not.toBeNull();
    expect(document.activeElement).toBe(seo);
    expect(seo.getAttribute('aria-pressed')).toBe('true');
    act(() => requestAgentPanel({ kind: 'settings' }));
    expect(document.activeElement).toBe(byTestId('agent-settings-toggle'));
    expect(seo.getAttribute('aria-pressed')).toBe('true');
  } finally {
    vi.unstubAllGlobals();
  }
});

// specs/workspace-layout.feature.md
test('narrow-docks-preserve-work shows new approvals over a folded Agent Panel', () => {
  vi.stubGlobal('innerWidth', 664);
  try {
    show(makeState());
    click('agent-toggle');
    click('seo-open');
    expect(byTestId('agent-panel')!.hidden).toBe(true);
    act(() => requestAgentPanel({ kind: 'settings' }));
    expect(byTestId('agent-panel')!.hidden).toBe(false);
    expect(document.activeElement).toBe(byTestId('agent-settings-toggle'));
    click('seo-open');
    expect(byTestId('agent-panel')!.hidden).toBe(true);
    byTestId('seo-open')!.focus();
    show(makeState({ running: true, approval: { request: approval(), queued: 0 } }));
    expect(byTestId('agent-panel')!.hidden).toBe(false);
    expect(byTestId('agent-approval')).not.toBeNull();
    expect(allowOnce().disabled).toBe(true);
    expect(document.activeElement).toBe(byTestId('seo-open'));
  } finally {
    vi.unstubAllGlobals();
  }
});
