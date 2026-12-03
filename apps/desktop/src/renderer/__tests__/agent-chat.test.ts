// @vitest-environment jsdom
// Spec: specs/agent-panel.spec.ts (AGENT_TRACE_TITLES, AGENT_TRACE_OTHER, AGENT_TRACE_STATE_TITLES, AGENT_TRACE_INPUT_LABEL,
// AGENT_TOOL_STATUS_LABELS, AGENT_UNTRUSTED_OUTPUT_LABEL, AGENT_MESSAGE_ACTIONS, AGENT_STARTER_PROMPTS, AGENT_EMPTY_WORDS,
// AGENT_SETUP_WORDS, AGENT_CHAT_TEST_IDS)
// Acceptance: specs/agent-panel.feature.md (The chat on AI Elements; Chat: trace-rows-title-and-fold, surfaces-draw-after-the-text,
// message-footer-copy-and-retry, starters-send-their-label); plan docs/plans/agent-ai-elements.md, Decisions 5–7 and 10
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import {
  AGENT_CHAT_TEST_IDS,
  AGENT_EMPTY_WORDS,
  AGENT_MESSAGE_ACTIONS,
  AGENT_SETUP_WORDS,
  AGENT_STARTER_PROMPTS,
  AGENT_TOOL_STATUS_LABELS,
  AGENT_TRACE_INPUT_LABEL,
  AGENT_TRACE_OTHER,
  AGENT_TRACE_STATE_TITLES,
  AGENT_TRACE_TITLES,
  AGENT_UNTRUSTED_OUTPUT_LABEL,
} from '@app/specs/agent-panel.spec';
import type { AgentActiveChatView, AgentMessageView, AgentSendResult, AgentToolCardView } from '@app/specs/agent-session.spec';
import { surfaceFixtureView, SURFACE_TEST_IDS } from '@app/specs/agent-surfaces.spec';
import { traceIcon, traceTitle } from '../agent-view';
import { card, setup } from './agent-fixtures';

const calls = vi.hoisted(() => ({
  send: vi.fn(async (..._args: unknown[]): Promise<AgentSendResult> => 'started'),
  copyMessage: vi.fn(async (..._args: unknown[]) => true),
}));
vi.mock('../agent-actions', () => ({ agentActions: calls }));
vi.mock('../ipc', () => ({ actions: { openBackgroundTab: vi.fn(async () => 1) } }));

const { AgentChat } = await import('../components/agent/AgentChat');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
const all = (id: string, within: ParentNode = host) => [...within.querySelectorAll<HTMLElement>(`[data-testid="${id}"]`)];
const one = (id: string, within: ParentNode = host) => within.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const click = (el: HTMLElement) => act(() => void el.dispatchEvent(new MouseEvent('click', { bubbles: true })));
const flush = () => act(async () => undefined);

const CHAT_ID = '00000000-0000-4000-8000-000000000001';
const user = (id: string, text: string, skill?: { id: string; name: string }): AgentMessageView => ({ kind: 'user', id, text, ...(skill ? { skill } : {}) });
const reply = (id: string, text: string, tools: AgentToolCardView[] = [], streaming = false): AgentMessageView => ({ kind: 'assistant', id, text, tools, streaming });
const chat = (messages: readonly AgentMessageView[]): AgentActiveChatView => ({
  id: CHAT_ID,
  title: 'Chat',
  tabId: 1,
  messages,
  truncated: false,
  running: false,
  error: null,
  chatgptError: null,
  usage: null,
  contextTokens: null,
  contextWindow: null,
  modelId: null,
  attachments: [],
});
const draw = async (active: AgentActiveChatView | null, running = false, ready = true) => {
  act(() => root.render(createElement(AgentChat, { active, running, setup: setup({ ready }), notice: null, onOpenSettings: () => undefined })));
  await act(async () => {
    await import('../components/agent/AgentSurface');
  });
};

beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  calls.send.mockClear();
  calls.copyMessage.mockClear();
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
});

describe('agent chat on AI Elements', () => {
  test('trace-rows-title-and-fold', async () => {
    // The titles, per status and tool.
    expect(traceTitle(card({ toolName: 'page_text', status: 'requested' }))).toBe(AGENT_TRACE_TITLES.page_text.doing);
    expect(traceTitle(card({ toolName: 'page_text', status: 'running' }))).toBe(AGENT_TRACE_TITLES.page_text.doing);
    expect(traceTitle(card({ toolName: 'page_text', status: 'done' }))).toBe(AGENT_TRACE_TITLES.page_text.done);
    expect(traceTitle(card({ toolName: 'page_text', status: 'failed' }))).toBe(AGENT_TRACE_TITLES.page_text.failed);
    for (const status of ['awaiting-approval', 'denied', 'expired'] as const) {
      expect(traceTitle(card({ toolName: 'execute_javascript', label: 'Run JavaScript on this page', status }))).toBe(`${AGENT_TRACE_STATE_TITLES[status]}: Run JavaScript on this page`);
    }
    expect(traceTitle(card({ toolName: 'mcp__docs__search', label: 'Search the docs', status: 'done' }))).toBe(`${AGENT_TRACE_OTHER.done}: Search the docs`);
    expect(traceTitle(card({ toolName: 'mcp__docs__search', label: 'Search the docs', status: 'running' }))).toBe(`${AGENT_TRACE_OTHER.doing}: Search the docs`);
    expect(traceTitle(card({ toolName: 'mcp__docs__search', label: 'Search the docs', status: 'failed' }))).toBe(`${AGENT_TRACE_OTHER.failed}: Search the docs`);
    expect(['requested', 'running', 'done', 'failed', 'denied', 'expired', 'awaiting-approval'].map((status) => traceIcon(status as AgentToolCardView['status']))).toEqual([
      'running',
      'running',
      'done',
      'failed',
      'stopped',
      'stopped',
      'waiting',
    ]);

    const markup = '<img src=x onerror="window.__pwned=1"><b>bold</b>';
    await draw(
      chat([
        user('u1', 'Read it'),
        reply('a1', 'Done.', [
          card({ callId: 'c1', toolName: 'page_text', inputPreview: '{"tab":"active"}', outputPreview: markup }),
          card({ callId: 'c2', toolName: 'mcp__docs__search', label: 'Search the docs', status: 'denied', outputPreview: null }),
        ]),
      ]),
    );
    const trace = one(AGENT_CHAT_TEST_IDS.trace)!;
    expect(trace.tagName).toBe('OL');
    const rows = all('agent-tool-card', trace);
    expect(rows.map((row) => [row.tagName, row.dataset['tool'], row.dataset['status'], row.dataset['untrusted']])).toEqual([
      ['LI', 'page_text', 'done', 'false'],
      ['LI', 'mcp__docs__search', 'denied', 'true'],
    ]);
    const [read, denied] = rows as [HTMLElement, HTMLElement];
    const toggle = one(AGENT_CHAT_TEST_IDS.traceToggle, read)!;
    expect(toggle.tagName).toBe('BUTTON');
    expect(toggle.textContent).toContain(AGENT_TRACE_TITLES.page_text.done);
    expect(one('agent-tool-status', read)!.textContent).toBe(AGENT_TOOL_STATUS_LABELS.done);
    expect(one('agent-tool-untrusted', read)).toBeNull();
    expect(one('agent-tool-status', denied)!.textContent).toBe(AGENT_TOOL_STATUS_LABELS.denied);
    expect(one('agent-tool-untrusted', denied)).not.toBeNull();
    expect(one(AGENT_CHAT_TEST_IDS.traceToggle, denied)!.textContent).toContain(`${AGENT_TRACE_STATE_TITLES.denied}: Search the docs`);
    // Folded: the input and output are in the document, hidden, under their captions; the output is text.
    const input = one('agent-tool-input', read)!;
    const output = one('agent-tool-output', read)!;
    expect(input.textContent).toBe('{"tab":"active"}');
    expect(output.textContent).toBe(markup);
    expect(output.children).toHaveLength(0);
    expect(input.closest('[data-slot="code-block"]')!.textContent).toContain(AGENT_TRACE_INPUT_LABEL);
    expect(output.closest('[data-slot="code-block"]')!.textContent).toContain(AGENT_UNTRUSTED_OUTPUT_LABEL);
    expect(input.closest('[data-slot="tool-content"]')!.hasAttribute('hidden')).toBe(true);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(input.closest('[data-slot="tool-content"]')!.hasAttribute('hidden')).toBe(false);
    // A call with no output folds to its input only.
    expect(one('agent-tool-output', denied)).toBeNull();
    expect(host.querySelector('img, b, script')).toBeNull();
  });

  test('surfaces-draw-after-the-text', async () => {
    const surface = card({ callId: 'call-s', toolName: 'show_surface', label: 'Show a result card', outputPreview: '{"shown":true}', surface: surfaceFixtureView('call-s') });
    await draw(chat([user('u1', 'Audit'), reply('a1', 'Here is **the** card.', [card(), surface])]));
    const message = all('agent-message').at(-1)!;
    const order = [...message.children].map((child) => (child as HTMLElement).dataset['testid']);
    expect(order).toEqual([AGENT_CHAT_TEST_IDS.trace, 'agent-assistant-text', AGENT_CHAT_TEST_IDS.surfaces, AGENT_CHAT_TEST_IDS.footer]);
    expect(one(SURFACE_TEST_IDS.surface, one(AGENT_CHAT_TEST_IDS.surfaces)!)).not.toBeNull();
    const row = all('agent-tool-card').find((el) => el.dataset['tool'] === 'show_surface')!;
    expect(one(AGENT_CHAT_TEST_IDS.traceToggle, row)!.textContent).toContain(AGENT_TRACE_TITLES.show_surface.done);
    expect(one('agent-tool-input', row)).not.toBeNull();
    expect(one('agent-tool-output', row)).toBeNull();
    // The reply's text is Markdown.
    expect(one('agent-assistant-text')!.querySelector('strong')!.textContent).toBe('the');
  });

  test('message-footer-copy-and-retry', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const messages = [user('u1', 'First'), reply('a1', '**One**'), user('u2', 'Second'), reply('a2', '- two')];
    await draw(chat(messages));
    const footers = all(AGENT_CHAT_TEST_IDS.footer);
    expect(footers).toHaveLength(2);
    // Copy on every reply; Retry on the last only.
    expect(footers.map((footer) => one(AGENT_CHAT_TEST_IDS.copy, footer) !== null)).toEqual([true, true]);
    expect(footers.map((footer) => one(AGENT_CHAT_TEST_IDS.retry, footer) !== null)).toEqual([false, true]);
    const copy = one(AGENT_CHAT_TEST_IDS.copy, footers[0])!;
    expect(copy.getAttribute('aria-label')).toBe(AGENT_MESSAGE_ACTIONS.copy);
    click(copy);
    await flush();
    // Main writes the reply's text (its raw Markdown); the chrome names the message only.
    expect(calls.copyMessage).toHaveBeenCalledExactlyOnceWith(CHAT_ID, 'a1');
    expect(copy.getAttribute('aria-label')).toBe(AGENT_MESSAGE_ACTIONS.copied);
    await act(async () => void vi.advanceTimersByTime(2000));
    expect(copy.getAttribute('aria-label')).toBe(AGENT_MESSAGE_ACTIONS.copy);
    // A refused copy says nothing was copied.
    calls.copyMessage.mockResolvedValueOnce(false);
    click(copy);
    await flush();
    expect(copy.getAttribute('aria-label')).toBe(AGENT_MESSAGE_ACTIONS.copy);
    // Retry sends the last user message's text.
    click(one(AGENT_CHAT_TEST_IDS.retry)!);
    expect(calls.send).toHaveBeenCalledExactlyOnceWith(CHAT_ID, 'Second');
    // While a turn runs (anywhere), no Retry.
    await draw(chat(messages), true);
    expect(one(AGENT_CHAT_TEST_IDS.retry)).toBeNull();
    // A streaming reply has no footer yet.
    await draw(chat([user('u1', 'First'), reply('a1', 'Partial', [], true)]));
    expect(one(AGENT_CHAT_TEST_IDS.footer)).toBeNull();
    // A skill run: the skill and its note again.
    calls.send.mockClear();
    await draw(chat([user('u1', 'mobile', { id: 'audit-this-page', name: 'Audit this page' }), reply('a1', 'Audited.')]));
    click(one(AGENT_CHAT_TEST_IDS.retry)!);
    expect(calls.send).toHaveBeenCalledExactlyOnceWith(CHAT_ID, { skillId: 'audit-this-page', userNote: 'mobile' });
    calls.send.mockClear();
    await draw(chat([user('u1', '', { id: 'audit-this-page', name: 'Audit this page' }), reply('a1', 'Audited.')]));
    click(one(AGENT_CHAT_TEST_IDS.retry)!);
    expect(calls.send).toHaveBeenCalledExactlyOnceWith(CHAT_ID, { skillId: 'audit-this-page' });
    // The user's turn: a bubble (text as text), its skill as a tag above it.
    const bubble = all('agent-message').find((el) => el.dataset['kind'] === 'user')!;
    expect(one('agent-message-skill', bubble)!.textContent).toBe('Skill: Audit this page');
  });

  test('starters-send-their-label', async () => {
    await draw(null);
    const empty = one('agent-empty')!;
    expect(empty.textContent).toContain(AGENT_EMPTY_WORDS.title);
    expect(empty.textContent).toContain(AGENT_EMPTY_WORDS.text);
    expect(one('agent-attach-hint', empty)).not.toBeNull();
    const starters = all(AGENT_CHAT_TEST_IDS.starter, one(AGENT_CHAT_TEST_IDS.starters)!) as HTMLButtonElement[];
    expect(starters.map((button) => button.textContent)).toEqual([...AGENT_STARTER_PROMPTS]);
    click(starters[2]!);
    expect(calls.send).toHaveBeenCalledExactlyOnceWith(null, AGENT_STARTER_PROMPTS[2]);
    // Resting while a turn runs anywhere.
    await draw(null, true);
    expect((all(AGENT_CHAT_TEST_IDS.starter) as HTMLButtonElement[]).every((button) => button.disabled)).toBe(true);
    // Not set up: the checklist card instead, its rows marked ok or warn.
    await draw(null, false, false);
    expect(one('agent-empty')).toBeNull();
    const hint = one('agent-setup-hint')!;
    expect(hint.textContent).toContain(AGENT_SETUP_WORDS.title);
    expect(one('agent-open-settings', hint)!.textContent).toBe(AGENT_SETUP_WORDS.open);
    const checks = all('agent-check', hint);
    expect(checks.length).toBeGreaterThan(0);
    expect(checks.some((row) => row.dataset['ok'] === 'false')).toBe(true);
    expect(checks.every((row) => row.querySelector(`[data-slot="item-media"]`) !== null)).toBe(true);
  });
});
