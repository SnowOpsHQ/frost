// @vitest-environment jsdom
// Spec: specs/agent-surfaces.spec.ts (SURFACE_NOT_DRAWN_MESSAGE, SURFACE_TEST_IDS, surfaceFixtureView)
// Acceptance: specs/agent-surfaces.feature.md (a-broken-surface-keeps-the-chrome); plan docs/plans/agent-surfaces.md, Decision 14;
// plan docs/plans/agent-ai-elements.md, Decision 7
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { SURFACE_NOT_DRAWN_MESSAGE, SURFACE_TEST_IDS, surfaceFixtureView } from '@app/specs/agent-surfaces.spec';
import type { AgentActiveChatView } from '@app/specs/agent-session.spec';
import { card, setup } from '../../../__tests__/agent-fixtures';

// The surface module, as a stand-in: its view throws, or loading it fails.
const mode = vi.hoisted(() => ({ failLoad: false }));
vi.mock('../AgentSurface', () => {
  if (mode.failLoad) throw new Error('the surface chunk did not load');
  return {
    default: () => {
      throw new Error('the view threw');
    },
  };
});
vi.mock('../../../agent-actions', () => ({ agentActions: { send: vi.fn(async () => 'started') } }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
const one = (id: string) => host.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const surfaceCard = card({ callId: 'call-s', toolName: 'show_surface', label: 'Show a result card', outputPreview: '{"shown":true}', surface: surfaceFixtureView('call-s') });
const active: AgentActiveChatView = {
  id: '00000000-0000-4000-8000-000000000001',
  title: 'Chat',
  tabId: 1,
  messages: [
    { kind: 'user', id: 'u1', text: 'Audit this page' },
    { kind: 'assistant', id: 'a1', text: 'Here it is.', tools: [card(), surfaceCard], streaming: false },
  ],
  truncated: false,
  running: false,
  error: null,
  chatgptError: null,
  usage: null,
  contextTokens: null,
  contextWindow: null,
  modelId: null,
  attachments: [],
};

beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  // React reports an error a boundary caught; the test reads the boundary's message instead.
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.restoreAllMocks();
  vi.resetModules();
  mode.failLoad = false;
});

async function drawChat() {
  const { AgentChat } = await import('../AgentChat');
  act(() => root.render(createElement(AgentChat, { active, running: false, setup: setup({ ready: true }), notice: null, onOpenSettings: () => undefined })));
  await act(async () => {
    await import('../AgentSurface').catch(() => undefined);
  });
  await act(async () => undefined);
}

for (const [label, failLoad] of [
  ['a view that throws', false],
  ['a surface module that fails to load', true],
] as const) {
  // Plan docs/plans/agent-ai-elements.md, Decision 7: the card's place is in the reply, after the text.
  test(`a-broken-surface-keeps-the-chrome: ${label} shows the not-drawn message in the card's place, and the rest of the chat stays`, async () => {
    mode.failLoad = failLoad;
    await drawChat();
    const cards = [...host.querySelectorAll<HTMLElement>('[data-testid="agent-tool-card"]')];
    expect(cards).toHaveLength(2);
    const broken = cards.find((el) => el.dataset['tool'] === 'show_surface')!;
    const message = one('agent-surfaces')!.querySelector<HTMLElement>(`[data-testid="${SURFACE_TEST_IDS.notDrawn}"]`);
    expect(message?.textContent).toBe(SURFACE_NOT_DRAWN_MESSAGE);
    expect(one(SURFACE_TEST_IDS.surface)).toBeNull();
    // The call's row, the other row and the messages are drawn as ever.
    expect(broken.textContent).toContain('Drew a card');
    expect(one('agent-assistant-text')!.textContent).toBe('Here it is.');
    expect(cards.find((el) => el.dataset['tool'] === 'page_text')!.querySelector('[data-testid="agent-tool-output"]')!.textContent).toBe('"hello"');
    expect([...host.querySelectorAll('[data-testid="agent-message"]')]).toHaveLength(2);
    expect(one('agent-chat')).not.toBeNull();
  });
}
