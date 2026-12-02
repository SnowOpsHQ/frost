// @vitest-environment jsdom
// Spec: specs/agent-surfaces.spec.ts (surfaceFixtureView, SURFACE_TEST_IDS), specs/agent-session.spec.ts (AgentToolCardView.surface,
// AgentSendResult)
// Acceptance: specs/agent-surfaces.feature.md (surface-draws-the-view, suggestions-rest-while-running, surface-never-asks)
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { SURFACE_TEST_IDS, surfaceFixtureView } from '@app/specs/agent-surfaces.spec';
import type { AgentActiveChatView, AgentMessageView, AgentSendResult } from '@app/specs/agent-session.spec';
import { card, setup } from '../../../__tests__/agent-fixtures';

const calls = vi.hoisted(() => ({ send: vi.fn(async (..._args: unknown[]): Promise<AgentSendResult> => 'started') }));
vi.mock('../../../agent-actions', () => ({ agentActions: calls }));

const { AgentToolCard } = await import('../AgentToolCard');
const { AgentChat } = await import('../AgentChat');
const { AgentSettings } = await import('../AgentSettings');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
const render = async (element: ReturnType<typeof createElement>) => {
  act(() => root.render(element));
  // The surface module loads on demand: let the import and Suspense settle.
  await act(async () => {
    await import('../AgentSurface');
  });
};
const all = (id: string) => [...host.querySelectorAll<HTMLElement>(`[data-testid="${id}"]`)];
const one = (id: string) => host.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const suggestions = () => all(SURFACE_TEST_IDS.suggestion) as HTMLButtonElement[];
const press = (button: HTMLElement) => act(() => button.dispatchEvent(new MouseEvent('click', { bubbles: true })));
const flush = () => act(async () => undefined);

const CHAT_ID = '00000000-0000-4000-8000-000000000001';
const surfaceCard = (changes = {}) =>
  card({ callId: 'call-s', toolName: 'show_surface', label: 'Show a result card', inputPreview: '{"components":[]}', outputPreview: '{"shown":true}', surface: surfaceFixtureView('call-s'), ...changes });
const assistant = (id: string, tools = [surfaceCard()]): AgentMessageView => ({ kind: 'assistant', id, text: 'Here is the page.', tools, streaming: false });
const user = (id: string, text = 'Audit this page'): AgentMessageView => ({ kind: 'user', id, text });
const chat = (messages: readonly AgentMessageView[], changes: Partial<AgentActiveChatView> = {}): AgentActiveChatView => ({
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
  ...changes,
});
const drawChat = (active: AgentActiveChatView, running: boolean) => render(createElement(AgentChat, { active, running, setup: setup({ ready: true }), notice: null, onOpenSettings: () => undefined }));

beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  calls.send.mockReset();
  calls.send.mockImplementation(async () => 'started');
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe('surface-draws-the-view', () => {
  test("a done show_surface card draws its surface in place of the output, and keeps its input", async () => {
    await render(createElement(AgentToolCard, { card: surfaceCard() }));
    const cardEl = one('agent-tool-card')!;
    const surface = cardEl.querySelector<HTMLElement>(`[data-testid="${SURFACE_TEST_IDS.surface}"]`);
    expect(surface).not.toBeNull();
    expect(surface!.dataset['surface']).toBe('call-s');
    expect(all(SURFACE_TEST_IDS.metric)).toHaveLength(1);
    expect(all(SURFACE_TEST_IDS.issue)).toHaveLength(3);
    expect(suggestions()).toHaveLength(2);
    // The output block is hidden for a shown surface; the input stays behind its disclosure.
    expect(one('agent-tool-output')).toBeNull();
    expect(one('agent-tool-input')!.textContent).toBe('{"components":[]}');
    expect(one('agent-tool-status')!.textContent).toBe('Done');
  });

  test('a surface on a card that is not done is not drawn, and a card with none shows its output as before', async () => {
    for (const status of ['running', 'failed', 'denied'] as const) {
      await render(createElement(AgentToolCard, { card: surfaceCard({ status }) }));
      expect(one(SURFACE_TEST_IDS.surface), status).toBeNull();
    }
    await render(createElement(AgentToolCard, { card: surfaceCard({ surface: undefined }) }));
    expect(one(SURFACE_TEST_IDS.surface)).toBeNull();
    expect(one('agent-tool-output')!.textContent).toBe('{"shown":true}');
  });

  test("a card's suggestions do nothing unless the chat enables them", async () => {
    await render(createElement(AgentToolCard, { card: surfaceCard() }));
    expect(suggestions()).toHaveLength(2);
    expect(suggestions().every((button) => button.disabled)).toBe(true);
  });
});

describe('suggestions-rest-while-running', () => {
  test('the last answer, with no turn running: a press sends the label once through agent.send and stays disabled once it started', async () => {
    await drawChat(chat([user('u1'), assistant('a1')]), false);
    expect(suggestions().every((button) => !button.disabled)).toBe(true);
    press(suggestions()[0]!);
    press(suggestions()[1]!);
    expect(calls.send).toHaveBeenCalledExactlyOnceWith(CHAT_ID, 'Explain the title issue');
    await flush();
    expect(suggestions().every((button) => button.disabled)).toBe(true);
  });

  test('disabled while any chat runs', async () => {
    // The app-wide flag: this chat is idle, another one runs.
    await drawChat(chat([user('u1'), assistant('a1')], { running: false }), true);
    expect(suggestions().every((button) => button.disabled)).toBe(true);
    press(suggestions()[0]!);
    expect(calls.send).not.toHaveBeenCalled();
  });

  test('disabled once a user message follows the surface', async () => {
    await drawChat(chat([user('u1'), assistant('a1'), user('u2', 'Something else'), assistant('a2', [])]), false);
    expect(suggestions()).toHaveLength(2);
    expect(suggestions().every((button) => button.disabled)).toBe(true);
  });

  test('a press whose send was refused releases the suggestions', async () => {
    for (const refused of ['busy', 'setup-needed', 'not-entitled', 'unavailable'] as const) {
      calls.send.mockReset();
      calls.send.mockImplementation(async () => refused);
      await drawChat(chat([user('u1'), assistant(`a-${refused}`)]), false);
      press(suggestions()[1]!);
      await flush();
      expect(calls.send, refused).toHaveBeenCalledExactlyOnceWith(CHAT_ID, 'Show every warning on this page');
      expect(suggestions().every((button) => !button.disabled), refused).toBe(true);
    }
  });
});

describe('surface-never-asks', () => {
  test('the settings line with reading tools off stays true: drawing a card asks nothing', () => {
    act(() => root.render(createElement(AgentSettings, { setup: setup(), grantsCount: 0, readToolsAllowed: false, chatRetention: '30d', onOpen: () => undefined })));
    expect(host.textContent).toContain('Reading tools ask first. Opening pages and clicking ask first unless you');
    expect(host.textContent).not.toContain('Every tool asks');
    act(() => root.render(createElement(AgentSettings, { setup: setup(), grantsCount: 0, readToolsAllowed: true, chatRetention: '30d', onOpen: () => undefined })));
    expect(host.textContent).toContain('Reading tools run without asking on public pages.');
  });
});
