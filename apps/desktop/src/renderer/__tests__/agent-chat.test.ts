// @vitest-environment jsdom
// Spec: specs/agent-panel.spec.ts (AGENT_TRACE_TITLES, AGENT_TRACE_OTHER, AGENT_TRACE_STATE_TITLES, AGENT_TRACE_INPUT_LABEL,
// AGENT_TOOL_STATUS_LABELS, AGENT_UNTRUSTED_OUTPUT_LABEL, AGENT_MESSAGE_ACTIONS, AGENT_STARTER_PROMPTS, AGENT_EMPTY_WORDS,
// AGENT_SETUP_WORDS, AGENT_CHAT_TEST_IDS)
// Acceptance: specs/agent-panel.feature.md (The chat on AI Elements; Chat: trace-rows-title-and-fold, surfaces-draw-after-the-text,
// message-footer-copy-and-retry, starters-send-their-label, toolbar-model-and-effort-menus, toolbar-skill-menu-searches); plan
// docs/plans/agent-ai-elements.md, Decisions 5–7, 9 and 10
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import {
  AGENT_CHAT_TEST_IDS,
  AGENT_EMPTY_WORDS,
  AGENT_MESSAGE_ACTIONS,
  AGENT_SETUP_WORDS,
  AGENT_POLISH_TEST_IDS,
  AGENT_REASONING_LABELS,
  AGENT_REPLY_WORDS,
  AGENT_STARTER_PROMPTS,
  AGENT_TOOL_STATUS_LABELS,
  AGENT_TRACE_INPUT_LABEL,
  AGENT_TRACE_OTHER,
  AGENT_TRACE_STATE_TITLES,
  AGENT_TOOLBAR_WORDS,
  AGENT_TRACE_TITLES,
  AGENT_UNTRUSTED_OUTPUT_LABEL,
  agentFindingPrompt,
} from '@app/specs/agent-panel.spec';
import type { SeoAudit } from '@app/seo-core';
import type { AgentActiveChatView, AgentMessageView, AgentSendResult, AgentToolCardView } from '@app/specs/agent-session.spec';
import { surfaceFixtureView, SURFACE_TEST_IDS } from '@app/specs/agent-surfaces.spec';
import { modelOptionGroups, reasoningSelect, traceIcon, traceTitle } from '../agent-view';
import { card, setup, SKILLS } from './agent-fixtures';

const calls = vi.hoisted(() => ({
  send: vi.fn(async (..._args: unknown[]): Promise<AgentSendResult> => 'started'),
  copyMessage: vi.fn(async (..._args: unknown[]) => true),
  setModel: vi.fn(async (..._args: unknown[]) => true),
  setReasoningEffort: vi.fn(async (..._args: unknown[]) => true),
  stop: vi.fn(async (..._args: unknown[]) => true),
  attachableTabs: vi.fn(async (..._args: unknown[]) => []),
  attachTab: vi.fn(async (..._args: unknown[]) => 'attached'),
  detachTab: vi.fn(async (..._args: unknown[]) => true),
}));
vi.mock('../agent-actions', () => ({ agentActions: calls }));
vi.mock('../ipc', () => ({ actions: { openBackgroundTab: vi.fn(async () => 1) } }));
vi.mock('../components/ai-elements/message', { spy: true });

const { Message, MessageActions } = await import('../components/ai-elements/message');
const { AgentChat } = await import('../components/agent/AgentChat');
const { AgentComposer } = await import('../components/agent/AgentComposer');
const menus = await import('../components/agent/AgentMenus');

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
/** The same messages once main says the turn finished: its last reply carries it. */
const finished = (messages: readonly AgentMessageView[]): AgentMessageView[] => messages.map((message, index) => (message.kind === 'assistant' && index === messages.length - 1 ? { ...message, finished: true } : message));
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
  act(() => root.render(createElement(AgentChat, { active, running, setup: setup({ ready }), onOpenSettings: () => undefined })));
  await act(async () => {
    await import('../components/agent/AgentSurface');
    await import('../components/agent/markdown');
  });
};

beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  for (const call of Object.values(calls)) call.mockClear();
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
});

describe('agent chat on AI Elements', () => {
  // specs/desktop-performance.feature.md — agent-stream-keeps-chat-history
  test('agent-stream-keeps-chat-history and updates changed text and actions in place', async () => {
    const stream = (part: string) => ({
      ...chat([user('u1', 'Question'), reply('a1', 'First answer'), user('u2', 'Next'), reply('a2', part, [], true)]),
      running: true,
    });
    await draw(stream('This'), true);
    const copy = one(AGENT_CHAT_TEST_IDS.copy)!;
    copy.focus();
    click(copy);
    await flush();
    vi.mocked(Message).mockClear();
    vi.mocked(MessageActions).mockClear();
    await draw(stream('This reply'), true);
    expect(all('agent-message').map((el) => el.textContent)).toEqual(['Question', 'First answer', 'Next', 'This reply']);
    expect.soft(Message).toHaveBeenCalledTimes(1);
    expect.soft(MessageActions).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(copy);
    expect(one(AGENT_CHAT_TEST_IDS.copyStatus)!.textContent).toBe(AGENT_MESSAGE_ACTIONS.copied);
    expect(one(AGENT_CHAT_TEST_IDS.retry)).toBeNull();
    await draw(chat([
      user('u1', 'Changed', { id: 'review', name: 'Review' }), reply('a1', 'Updated'),
      user('u2', 'New prompt'), reply('a2', 'Finished'),
    ]));
    expect(all('agent-message').map((el) => el.textContent)).toEqual(['Skill: ReviewChanged', 'Updated', 'New prompt', 'Finished']);
    expect(all(AGENT_CHAT_TEST_IDS.copy)).toHaveLength(2);
    await draw(chat([user('u1', 'Question'), reply('a1', 'Updated', [card({ toolName: 'page_text', status: 'done' })])]));
    expect(one(AGENT_POLISH_TEST_IDS.steps)).not.toBeNull();
    click(one(AGENT_CHAT_TEST_IDS.retry)!);
    await flush();
    expect(calls.send).toHaveBeenCalledWith(CHAT_ID, 'Question');
  });

  // specs/desktop-performance.feature.md — agent-late-scroll-after-resize
  test('agent-late-scroll-after-resize', async () => {
    const turn = chat([user('u1', 'Read it'), reply('a1', 'Done.', [])]);
    await draw(turn);
    const region = one('agent-chat')!;
    let height = 520;
    let top = 0;
    Object.defineProperties(region, {
      scrollHeight: { value: 1100 },
      clientHeight: { get: () => height },
      scrollTop: { get: () => top, set: (y: number) => { top = Math.min(y, 1100 - height); } },
    });
    await draw(turn);
    expect(top).toBe(580);
    // The draft grew before Chromium delivered the earlier scroll event.
    height = 460;
    act(() => region.dispatchEvent(new Event('scroll')));
    expect(one('agent-latest')).toBeNull();
    await draw(turn);
    expect(top).toBe(640);
    top = 400;
    act(() => region.dispatchEvent(new Event('scroll')));
    expect(one('agent-latest')).not.toBeNull();
    await draw(turn);
    expect(top).toBe(400);
  });

  // specs/desktop-performance.feature.md — agent-return-to-end
  test('agent-return-to-end', async () => {
    const turn = chat([user('u1', 'Review'), reply('a1', 'Done.', [])]);
    await draw(turn);
    const region = one('agent-chat')!;
    let height = 400;
    let top = 0;
    Object.defineProperties(region, {
      scrollHeight: { value: 900 },
      clientHeight: { get: () => height },
      scrollTop: { get: () => top, set: (y: number) => { top = Math.min(y, 900 - height); } },
    });
    const scroll = (position: number) => {
      top = position;
      act(() => region.dispatchEvent(new Event('scroll')));
    };
    await draw(turn);
    scroll(230);
    expect(one('agent-latest')).not.toBeNull();
    height = 330;
    scroll(570);
    expect(one('agent-latest')).toBeNull();
    // Adjust the last few pixels. A late scroll at that offset is still at the end.
    scroll(564);
    height = 260;
    scroll(564);
    expect(one('agent-latest')).toBeNull();
    await draw(turn);
    expect(top).toBe(640);
    scroll(570);
    expect(one('agent-latest')).not.toBeNull();
    await draw(turn);
    expect(top).toBe(570);
  });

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
    // The reply is complete, so its steps are in its last line, open here: one was denied and one is an MCP server's.
    const steps = one(AGENT_POLISH_TEST_IDS.steps)!;
    expect(steps.getAttribute('aria-expanded')).toBe('true');
    expect(steps.textContent).toBe(`2 steps: ${AGENT_TRACE_TITLES.page_text.done}, ${AGENT_TRACE_STATE_TITLES.denied}: Search the docs`);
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
    expect(order).toEqual(['agent-assistant-text', AGENT_CHAT_TEST_IDS.surfaces]);
    // Complete, the reply ends in one line: its steps, folded, then Copy.
    const steps = one(AGENT_POLISH_TEST_IDS.steps)!;
    expect(message.compareDocumentPosition(steps) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(steps.getAttribute('aria-expanded')).toBe('false');
    expect(steps.parentElement!.contains(one(AGENT_CHAT_TEST_IDS.footer))).toBe(true);
    click(steps);
    await flush();
    expect(one(SURFACE_TEST_IDS.surface, one(AGENT_CHAT_TEST_IDS.surfaces)!)).not.toBeNull();
    const row = all('agent-tool-card').find((el) => el.dataset['tool'] === 'show_surface')!;
    expect(one(AGENT_CHAT_TEST_IDS.traceToggle, row)!.textContent).toContain(AGENT_TRACE_TITLES.show_surface.done);
    expect(one('agent-tool-input', row)).not.toBeNull();
    expect(one('agent-tool-output', row)).toBeNull();
    // The reply's text is Markdown.
    expect(one('agent-assistant-text')!.querySelector('strong')!.textContent).toBe('the');
  });

  test('complete-reply-leads-with-its-closing-sentence', async () => {
    const surface = card({ callId: 'call-s', toolName: 'show_surface', label: 'Show a result card', surface: surfaceFixtureView('call-s') });
    const turn = (streaming: boolean) => [user('u1', 'Audit'), reply('a1', 'I will read the audit.', [card()]), reply('a2', '', [surface]), reply('a3', 'Fix the title first.', [], streaming)];
    const texts = () => all('agent-assistant-text').map((el) => el.textContent);
    // Under way, nothing moves: the order it was written in, each message's trace over its words, no last line.
    await draw({ ...chat(turn(true)), running: true }, true);
    expect(texts()).toEqual(['I will read the audit.', 'Fix the title first.']);
    expect(one(AGENT_POLISH_TEST_IDS.turn)!.dataset['complete']).toBe('false');
    expect(all(AGENT_CHAT_TEST_IDS.trace)).toHaveLength(2);
    expect(one(AGENT_POLISH_TEST_IDS.steps)).toBeNull();
    // The last words are written but the turn still runs: still nothing.
    await draw({ ...chat(turn(false)), running: true }, true);
    expect(texts()).toEqual(['I will read the audit.', 'Fix the title first.']);
    // Stopped or failed part-way: main clears `streaming`, but the cut-off words are no heading.
    await draw(chat(turn(false)));
    expect(texts()).toEqual(['I will read the audit.', 'Fix the title first.']);
    expect(all('agent-message').filter((el) => el.dataset['lead'] === 'true')).toHaveLength(0);
    // Finished: the closing sentence leads; the rest keeps its order.
    await draw(chat(finished(turn(false))));
    expect(texts()).toEqual(['Fix the title first.', 'I will read the audit.']);
    expect(all('agent-message').filter((el) => el.dataset['lead'] === 'true')).toHaveLength(1);
    // The last line opens the steps and the reply in the order it was written.
    const folded = () => one(AGENT_POLISH_TEST_IDS.asWritten)!.closest('[hidden]') !== null;
    expect(folded()).toBe(true);
    click(one(AGENT_POLISH_TEST_IDS.steps)!);
    await flush();
    expect(folded()).toBe(false);
    expect(all('agent-tool-card', one(AGENT_CHAT_TEST_IDS.trace)!)).toHaveLength(2);
    expect([...one(AGENT_POLISH_TEST_IDS.asWritten)!.querySelectorAll('p')].map((el) => el.textContent)).toEqual([AGENT_REPLY_WORDS.asWritten, 'I will read the audit.', 'Fix the title first.']);
    // One Copy for the reply (main writes all of it, in order).
    expect(all(AGENT_CHAT_TEST_IDS.copy)).toHaveLength(1);
    click(one(AGENT_CHAT_TEST_IDS.copy)!);
    await flush();
    expect(calls.copyMessage).toHaveBeenCalledExactlyOnceWith(CHAT_ID, 'a3');
  });

  test('empty-chat-offers-the-audit', async () => {
    const finding = (ruleId: string, title: string, severity: string) => ({ ruleId, title, severity, category: 'title' });
    const audit = { score: 72, band: 'fair', indexable: true, counts: { error: 1, warning: 1, info: 1 }, page: { url: 'https://a.example/', title: { text: '<b>Shop</b>', length: 11 } }, findings: [finding('w', 'Title is short', 'warning'), finding('i', 'A notice', 'info'), finding('e', 'Title is missing', 'error')] } as unknown as SeoAudit;
    const empty = (value: SeoAudit | null, running = false) => act(() => root.render(createElement(AgentChat, { active: null, running, setup: setup({ ready: true }), audit: value, onOpenSettings: () => undefined })));
    empty(audit);
    const box = one(AGENT_POLISH_TEST_IDS.emptyAudit)!;
    expect(box.textContent).toContain('72');
    // The page's title is text.
    expect(box.textContent).toContain('<b>Shop</b>');
    expect(box.querySelector('b')).toBeNull();
    const findings = all(AGENT_POLISH_TEST_IDS.finding) as HTMLButtonElement[];
    expect(findings.map((button) => button.dataset['rule'])).toEqual(['e', 'w']);
    click(findings[0]!);
    click(findings[0]!);
    await flush();
    expect(calls.send).toHaveBeenCalledExactlyOnceWith(null, agentFindingPrompt('Title is missing'));
    empty(audit, true);
    expect((all(AGENT_POLISH_TEST_IDS.finding) as HTMLButtonElement[]).every((button) => button.disabled)).toBe(true);
    // No finished audit: the invitation, and no score.
    empty(null);
    expect(one(AGENT_POLISH_TEST_IDS.emptyAudit)).toBeNull();
    expect(one('agent-empty')!.textContent).toContain(AGENT_EMPTY_WORDS.title);
    expect(one('agent-empty')!.querySelector('[data-logo]')).not.toBeNull();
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
    // ...and announced in a polite live region beside the button.
    const status = one(AGENT_CHAT_TEST_IDS.copyStatus, footers[0])!;
    expect(status.getAttribute('role')).toBe('status');
    expect(status.textContent).toBe(AGENT_MESSAGE_ACTIONS.copied);
    await act(async () => void vi.advanceTimersByTime(2000));
    expect(status.textContent).toBe('');
    expect(copy.getAttribute('aria-label')).toBe(AGENT_MESSAGE_ACTIONS.copy);
    // A refused copy says nothing was copied.
    calls.copyMessage.mockResolvedValueOnce(false);
    click(copy);
    await flush();
    expect(copy.getAttribute('aria-label')).toBe(AGENT_MESSAGE_ACTIONS.copy);
    // Retry sends the last user message's text, once however fast it is pressed again.
    const retry = one(AGENT_CHAT_TEST_IDS.retry)!;
    click(retry);
    click(retry);
    await flush();
    expect(calls.send).toHaveBeenCalledExactlyOnceWith(CHAT_ID, 'Second');
    expect(one(AGENT_CHAT_TEST_IDS.retry)).toBeNull();
    // The turn ran and finished between two looks at main's state, in a chat at its display limit (same count):
    // the new last message releases the latch.
    await draw(chat([user('u2', 'Second'), reply('a2', '- two'), user('u3', 'Second'), reply('a3', '- two again')]));
    expect(one(AGENT_CHAT_TEST_IDS.retry)).not.toBeNull();
    // So does another chat; and the first chat's late refusal never frees the new chat's own send.
    let refuse: (result: AgentSendResult) => void = () => undefined;
    calls.send.mockImplementationOnce(() => new Promise((resolve) => (refuse = resolve)));
    click(one(AGENT_CHAT_TEST_IDS.retry)!);
    await flush();
    await draw({ ...chat(messages), id: '00000000-0000-4000-8000-000000000002' });
    expect(one(AGENT_CHAT_TEST_IDS.retry)).not.toBeNull();
    calls.send.mockImplementationOnce(() => new Promise(() => undefined));
    click(one(AGENT_CHAT_TEST_IDS.retry)!);
    await flush();
    expect(one(AGENT_CHAT_TEST_IDS.retry)).toBeNull();
    await act(async () => refuse('busy'));
    expect(one(AGENT_CHAT_TEST_IDS.retry)).toBeNull();
    calls.send.mockClear();
    // While a turn runs (anywhere), no Retry.
    await draw(chat(messages), true);
    expect(one(AGENT_CHAT_TEST_IDS.retry)).toBeNull();
    // A streaming reply has no footer yet.
    await draw(chat([user('u1', 'First'), reply('a1', 'Partial', [], true)]));
    expect(one(AGENT_CHAT_TEST_IDS.footer)).toBeNull();
    // A skill run has no Retry: its shown text is main's (page, target query, note), not the request that ran it.
    await draw(chat([user('u1', 'Page: https://example.com/\nTarget query: shoes\nmobile', { id: 'audit-this-page', name: 'Audit this page' }), reply('a1', 'Audited.')]));
    expect(one(AGENT_CHAT_TEST_IDS.footer)).not.toBeNull();
    expect(one(AGENT_CHAT_TEST_IDS.retry)).toBeNull();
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
    click(starters[2]!);
    await flush();
    // Once, however fast it is pressed again.
    expect(calls.send).toHaveBeenCalledExactlyOnceWith(null, AGENT_STARTER_PROMPTS[2]);
    // Even two presses in one batch, before React draws in between, send once.
    calls.send.mockClear();
    await draw({ ...chat([]), id: '00000000-0000-4000-8000-000000000003' });
    const again = all(AGENT_CHAT_TEST_IDS.starter)[1]!;
    act(() => {
      again.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      again.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await flush();
    expect(calls.send).toHaveBeenCalledOnce();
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

describe('the message box on AI Elements', () => {
  // The menus portal to the document's body (Base UI), so they are looked up there.
  const inDocument = (id: string) => [...document.querySelectorAll<HTMLElement>(`[data-testid="${id}"]`)];
  const box = (props: Partial<Parameters<typeof AgentComposer>[0]> = {}) =>
    act(() => root.render(createElement(AgentComposer, { menus, chatId: CHAT_ID, running: false, stopChatId: null, inputRef: { current: null }, ...props })));
  const open = async (trigger: HTMLElement) => {
    click(trigger);
    await flush();
  };

  // Acceptance: specs/agent-model-logos.feature.md
  test('agent-model-menu-logos', async () => {
    box({ setup: setup({ ready: true }) });
    const model = one(AGENT_CHAT_TEST_IDS.modelMenu)!;
    const logo = (node: HTMLElement) => node.querySelector('[data-logo][aria-hidden="true"]')?.getAttribute('data-logo');
    expect(logo(model)).toBe('anthropic');
    await open(model);
    expect(inDocument(AGENT_CHAT_TEST_IDS.modelOption).map(logo)).toEqual(['anthropic', 'anthropic', 'openai', 'openai']);
    box({ setup: setup({ ready: true, modelId: 'openai/gpt-5' }) });
    expect(logo(model)).toBe('openai');
    box({ setup: setup({ route: 'chatgpt', allowedModels: [] }) });
    expect(one(AGENT_CHAT_TEST_IDS.modelMenu)).toBeNull();
  });

  test('toolbar-model-and-effort-menus', async () => {
    const ready = setup({ ready: true });
    box({ setup: ready });
    const toolbar = one(AGENT_CHAT_TEST_IDS.toolbar)!;
    const model = one(AGENT_CHAT_TEST_IDS.modelMenu, toolbar) as HTMLButtonElement;
    expect(model.textContent).toContain('Sonnet 5.5');
    // The button's short name keeps the full one as its title.
    expect(model.title).toContain('Claude Sonnet 5.5');
    await open(model);
    // The route's models, grouped by provider, the one in use checked.
    const options = inDocument(AGENT_CHAT_TEST_IDS.modelOption);
    expect(options.map((option) => option.dataset['value'])).toEqual(modelOptionGroups(ready).flatMap((group) => group.options.map((option) => option.value)));
    expect(options.find((option) => option.getAttribute('aria-checked') === 'true')!.dataset['value']).toBe(ready.modelId);
    click(options.find((option) => option.dataset['value'] === 'openai/gpt-5')!);
    await flush();
    expect(calls.setModel).toHaveBeenCalledExactlyOnceWith('gateway', 'openai/gpt-5');
    expect(inDocument(AGENT_CHAT_TEST_IDS.modelOption)).toHaveLength(0);

    // The Effort menu: the levels main offers this model, the one in effect checked.
    const effort = one(AGENT_CHAT_TEST_IDS.effortMenu) as HTMLButtonElement;
    expect(effort.textContent).toBe(AGENT_TOOLBAR_WORDS.effortAuto);
    expect(effort.getAttribute('aria-label')).toBe(`${AGENT_TOOLBAR_WORDS.effortMenu}: ${AGENT_REASONING_LABELS.auto}`);
    expect(effort.disabled).toBe(false);
    await open(effort);
    const levels = inDocument(AGENT_CHAT_TEST_IDS.effortOption);
    expect(levels.map((level) => level.dataset['value'])).toEqual(reasoningSelect(ready).options.map((option) => option.value));
    click(levels.find((level) => level.dataset['value'] === 'high')!);
    await flush();
    expect(calls.setReasoningEffort).toHaveBeenCalledExactlyOnceWith('high');

    // A refusal says so.
    calls.setReasoningEffort.mockResolvedValueOnce(false);
    await open(one(AGENT_CHAT_TEST_IDS.effortMenu)!);
    click(inDocument(AGENT_CHAT_TEST_IDS.effortOption).find((level) => level.dataset['value'] === 'low')!);
    await flush();
    expect(one(AGENT_CHAT_TEST_IDS.toolbarMessage)!.textContent).toBe('That choice could not be saved.');

    // Only Auto offered: Effort is shown but cannot be opened.
    box({ setup: setup({ ready: true, reasoning: { effort: 'auto', levels: ['auto'] } }) });
    expect((one(AGENT_CHAT_TEST_IDS.effortMenu) as HTMLButtonElement).disabled).toBe(true);
    // While a turn runs, both are disabled.
    box({ setup: ready, running: true, stopChatId: CHAT_ID });
    expect((one(AGENT_CHAT_TEST_IDS.modelMenu) as HTMLButtonElement).disabled).toBe(true);
    expect((one(AGENT_CHAT_TEST_IDS.effortMenu) as HTMLButtonElement).disabled).toBe(true);
    expect(one('agent-send')).toBeNull();
    expect(one('agent-stop')).not.toBeNull();
    // A turn that starts while a menu is open closes it, and it does not open again when the turn ends.
    calls.setModel.mockClear();
    box({ setup: ready });
    await open(one(AGENT_CHAT_TEST_IDS.modelMenu)!);
    const stale = inDocument(AGENT_CHAT_TEST_IDS.modelOption).find((option) => option.dataset['value'] === 'openai/gpt-5')!;
    expect(stale).toBeDefined();
    box({ setup: ready, running: true, stopChatId: CHAT_ID });
    await flush();
    expect(inDocument(AGENT_CHAT_TEST_IDS.modelOption)).toHaveLength(0);
    click(stale);
    await flush();
    expect(calls.setModel).not.toHaveBeenCalled();
    box({ setup: ready });
    await flush();
    expect(inDocument(AGENT_CHAT_TEST_IDS.modelOption)).toHaveLength(0);
    // The idle box has no muted fill (Send is disabled while the field is empty); a running one has.
    expect(one('agent-composer')!.querySelector('[data-slot="input-group"]')!.className).not.toContain('tw:bg-muted');
    box({ setup: ready, running: true, stopChatId: CHAT_ID });
    expect(one('agent-composer')!.querySelector('[data-slot="input-group"]')!.className).toContain('tw:bg-muted');
    // No model to choose (ChatGPT before its account lists one): no menus.
    box({ setup: setup({ route: 'chatgpt', allowedModels: [] }) });
    expect(one(AGENT_CHAT_TEST_IDS.modelMenu)).toBeNull();
    expect(one(AGENT_CHAT_TEST_IDS.effortMenu)).toBeNull();
  });

  test('toolbar-skill-menu-searches', async () => {
    const skills = [SKILLS[0]!, { ...SKILLS[1]!, enabled: false }, SKILLS[2]!];
    box({ skills });
    const picker = one('agent-skill-picker') as HTMLButtonElement;
    expect(picker.textContent).toContain(AGENT_TOOLBAR_WORDS.skill);
    await open(picker);
    const choices = () => inDocument(AGENT_CHAT_TEST_IDS.skillOption).map((option) => option.dataset['skill']);
    // "Write a message", then the skills switched on, under their headings.
    expect(choices()).toEqual(['', 'audit-this-page', 'plain-skill']);
    expect(inDocument(AGENT_CHAT_TEST_IDS.skillOption)[0]!.textContent).toBe(AGENT_TOOLBAR_WORDS.noSkill);
    const menu = inDocument(AGENT_CHAT_TEST_IDS.skillMenu)[0]!;
    expect([...menu.querySelectorAll('[role="group"]')].map((group) => group.getAttribute('aria-label'))).toEqual([AGENT_TOOLBAR_WORDS.noSkill, 'This page', 'Your skills']);
    // The search sits inside and narrows them.
    const search = inDocument('agent-skill-search')[0] as HTMLInputElement;
    expect(menu.contains(search)).toBe(true);
    // The search shown now (the menu draws a new one each time it opens).
    const type = (value: string) =>
      act(() => {
        const field = inDocument('agent-skill-search')[0] as HTMLInputElement;
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, value);
        field.dispatchEvent(new Event('input', { bubbles: true }));
      });
    type('PLAIN');
    expect(choices()).toEqual(['', 'plain-skill']);
    type('zzz');
    expect(choices()).toEqual(['']);
    expect(inDocument('agent-skill-no-match')[0]!.textContent).toBe('No skills match');
    type('');
    // Picking one shows its form and Run, and closes the menu.
    click(inDocument(AGENT_CHAT_TEST_IDS.skillOption).find((option) => option.dataset['skill'] === 'audit-this-page')!);
    await flush();
    expect(inDocument(AGENT_CHAT_TEST_IDS.skillMenu)).toHaveLength(0);
    expect(one('agent-composer')!.dataset['mode']).toBe('skill');
    expect(one('agent-skill-description')!.textContent).toBe('Summarise the audit. Sends the address and title.');
    expect(one('agent-input')).toBeNull();
    expect(one('agent-send')).toBeNull();
    expect(one('agent-skill-picker')!.textContent).toContain('Audit this page');
    const note = one('agent-skill-input-userNote') as HTMLInputElement;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(note, ' mobile ');
      note.dispatchEvent(new Event('input', { bubbles: true }));
    });
    click(one('agent-skill-run')!);
    await flush();
    expect(calls.send).toHaveBeenCalledExactlyOnceWith(CHAT_ID, { page: null, skillId: 'audit-this-page', userNote: 'mobile' });
    expect(one('agent-composer')!.dataset['mode']).toBe('message');
    // While a turn runs the menu is disabled; one open when the turn starts closes, its search cleared.
    box({ skills });
    await open(one('agent-skill-picker')!);
    type('zzz');
    expect(choices()).toEqual(['']);
    box({ skills, running: true, stopChatId: CHAT_ID });
    await flush();
    expect((one('agent-skill-picker') as HTMLButtonElement).disabled).toBe(true);
    expect(inDocument(AGENT_CHAT_TEST_IDS.skillMenu)).toHaveLength(0);
    box({ skills });
    await flush();
    expect(inDocument(AGENT_CHAT_TEST_IDS.skillMenu)).toHaveLength(0);
    await open(one('agent-skill-picker')!);
    expect((inDocument('agent-skill-search')[0] as HTMLInputElement).value).toBe('');
  });

  test('attach-menu-focus-and-busy', async () => {
    const tab = { tabId: 4, title: 'Docs', origin: 'https://docs.example' };
    calls.attachableTabs.mockResolvedValue([tab] as never[]);
    const inputRef = { current: null as HTMLTextAreaElement | null };
    box({ inputRef });
    const plus = one('agent-attach') as HTMLButtonElement;
    plus.focus();
    await open(plus);
    // Opened from its button, the menu takes focus: its first tab.
    const option = one('agent-attach-option')!;
    expect(document.activeElement).toBe(option);
    // Escape on the menu closes it and returns focus to the message field.
    act(() => void option.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    expect(one('agent-attach-menu')).toBeNull();
    expect(document.activeElement).toBe(one('agent-input'));
    // Escape on the button closes it too.
    plus.focus();
    await open(plus);
    act(() => void plus.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    expect(one('agent-attach-menu')).toBeNull();
    // A turn that starts while it is open closes it: no tab is attached mid-turn.
    await open(plus);
    expect(one('agent-attach-menu')).not.toBeNull();
    box({ inputRef, running: true, stopChatId: CHAT_ID });
    await flush();
    expect(one('agent-attach-menu')).toBeNull();
    expect(calls.attachTab).not.toHaveBeenCalled();
    // The focus request belongs to the button's own opening: closed before its tabs are listed, a later `@`
    // opening leaves focus in the message field.
    box({ inputRef });
    await flush();
    let list: (tabs: never[]) => void = () => undefined;
    calls.attachableTabs.mockImplementationOnce(() => new Promise((resolve) => (list = resolve)));
    click(plus);
    act(() => void plus.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    expect(one('agent-attach-menu')).toBeNull();
    const input = one('agent-input') as HTMLTextAreaElement;
    input.focus();
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(input, '@');
      input.setSelectionRange(1, 1);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await flush();
    await act(async () => list([tab] as never[]));
    expect(one('agent-attach-option')).not.toBeNull();
    expect(document.activeElement).toBe(input);
    calls.attachableTabs.mockResolvedValue([]);
  });
});
