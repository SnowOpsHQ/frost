// @vitest-environment jsdom
// Spec: specs/agent-panel.spec.ts (AGENT_PANEL_STORAGE_KEY), specs/agent-session.spec.ts (AgentState.approval,
// APPROVAL_ENABLE_DELAY_MS)
// Acceptance: specs/agent-panel.feature.md (agent-panel-swapped-approval-starts-disarmed,
// agent-panel-approval-opens-without-changing-the-preference, agent-panel-palette-requests-move-focus,
// agent-toggle-badge-and-focus, agent-header-titles-and-back, agent-waiting-replaces-the-message-box)
import { act, createElement, Fragment } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { AGENT_PANEL_STORAGE_KEY, AGENT_POLISH_TEST_IDS, AGENT_VIEW_TITLES, AGENT_VIEWS, agentViewBack, agentViewHasComposer, type AgentView } from '@app/specs/agent-panel.spec';
import { APPROVAL_ENABLE_DELAY_MS, type AgentState } from '@app/specs/agent-session.spec';
import { SKILLS, approval, state as makeState } from './agent-fixtures';

// The panel's state comes from a stand-in for `useAgentState` that the test sets.
const current = vi.hoisted(() => ({ state: null as AgentState | null }));
vi.mock('../hooks/useAgentState', () => ({ useAgentState: () => current.state }));
vi.mock('../agent-actions', () => ({
  agentActions: new Proxy({}, { get: () => vi.fn(async () => true) }),
}));
vi.mock('../ipc', () => ({ ipc: {} }));
const { AgentPanel } = await import('../components/agent/AgentPanel');
const { AgentToggle } = await import('../components/agent/AgentToggle');
const { useAgentPanel } = await import('../components/agent/useAgentPanel');
const { requestAgentPanel } = await import('../agent-palette');

/** What `App.tsx` does: one `useAgentPanel` for the chrome row's toggle and the panel. */
function Harness() {
  const agent = useAgentPanel();
  return createElement(Fragment, null, createElement(AgentToggle, { agent }), createElement(AgentPanel, { tab: undefined, agent }));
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
  window.localStorage.clear();
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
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
