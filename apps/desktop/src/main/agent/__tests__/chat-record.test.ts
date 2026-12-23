// Spec: specs/agent-surfaces.spec.ts (AGENT_SURFACE_LIMITS, surfaceFixtureView), specs/agent-surfaces.schema.ts
// (AgentSurfaceViewSchema), specs/agent-data.spec.ts (STORED_CHAT_ROW_MAX_CHARS), specs/agent-session.spec.ts
// (MAX_TOOL_CARDS_PER_TURN, TOOL_CARD_INPUT_PREVIEW_CHARS, TOOL_CARD_OUTPUT_PREVIEW_CHARS)
// Acceptance: specs/agent-surfaces.feature.md (`stored-surface-is-rechecked`) · plan docs/plans/agent-surfaces.md, Decision 10
import { afterEach, describe, expect, test, vi } from 'vitest';
import { STORED_CHAT_ROW_MAX_CHARS } from '@app/specs/agent-data.spec';
import { AGENT_PROTOCOL_LIMITS } from '@app/specs/agent-protocol.schema';
import { MAX_TOOL_CARDS_PER_TURN, TOOL_CARD_INPUT_PREVIEW_CHARS, TOOL_CARD_OUTPUT_PREVIEW_CHARS, type AgentState } from '@app/specs/agent-session.spec';
import { AGENT_SURFACE_LIMITS as L, SURFACE_FIXTURE_INPUT, surfaceFixtureView, type AgentSurfaceView } from '@app/specs/agent-surfaces.spec';
import { AgentSurfaceViewSchema } from '@app/specs/agent-surfaces.schema';
import { createChatHistory, createMemoryChatsStore } from '../chat-history';
import { decodeRows, encodeChat, encodeEntries, type ChatSnapshot, type EntrySnapshot, type ToolCardSnapshot } from '../chat-record';
import { setupSession } from './session-fakes';

let sessions: Awaited<ReturnType<typeof setupSession>>[] = [];
afterEach(() => {
  for (const s of sessions) s.stop();
  sessions = [];
});

const shownCard = (callId = 'call-s', surface: unknown = surfaceFixtureView(callId)): ToolCardSnapshot =>
  ({ callId, toolName: 'show_surface', status: 'done', code: null, inputPreview: '{"components":[]}', outputPreview: '{"shown":true}', surface }) as ToolCardSnapshot;
const chatWith = (tools: readonly ToolCardSnapshot[]): ChatSnapshot => ({
  id: '00000000-0000-4000-8000-000000000042',
  title: 'Surfaces',
  createdAt: 1,
  updatedAt: 2,
  modelId: 'anthropic/claude-sonnet-5-5',
  usage: null,
  contextTokens: null,
  truncated: false,
  archivedAt: null,
  titleByUser: false,
  history: [{ role: 'user', content: 'How is it?' }],
  entries: [
    { kind: 'user', text: 'How is it?', tools: [] },
    { kind: 'assistant', text: 'Here.', tools },
  ],
});
/** Each stored entry row as plain JSON, to tamper with. */
const rowsOf = (tools: readonly ToolCardSnapshot[]) => encodeChat(chatWith(tools)).rows;
const tamper = (tools: readonly ToolCardSnapshot[], change: (card: Record<string, unknown>) => void) => {
  const rows = rowsOf(tools);
  const entry = JSON.parse(rows.entries[1]!) as { tools: Record<string, unknown>[] };
  change(entry.tools[0]!);
  return { messages: rows.messages, entries: [rows.entries[0]!, JSON.stringify(entry)] };
};

/** A valid view of exactly `L.maxViewChars` characters as JSON (metrics at the text cap, the last trimmed). */
function largestView(surfaceId: string): AgentSurfaceView {
  const items: { kind: 'metric'; id: string; label: string; value: string; caption: string | null; tone: 'neutral' }[] = [];
  const view = { surfaceId, items };
  const text = 'x'.repeat(L.maxTextChars);
  while (JSON.stringify(view).length < L.maxViewChars) items.push({ kind: 'metric', id: `m${items.length}`, label: text, value: text, caption: text, tone: 'neutral' });
  const last = items.at(-1)!;
  last.caption = last.caption!.slice(0, last.caption!.length - (JSON.stringify(view).length - L.maxViewChars));
  return view;
}

describe('stored surfaces', () => {
  test('stored-surface-is-rechecked: a stored surface is read back', () => {
    const tools = [shownCard()];
    const rows = rowsOf(tools);
    expect(JSON.parse(rows.entries[1]!).tools[0].surface).toEqual(surfaceFixtureView('call-s'));
    const decoded = decodeRows(rows);
    expect(decoded.exact).toBe(true);
    expect(decoded.entries[1]!.tools).toEqual([shownCard()]);
    // A card without a surface stores none.
    const plain = { callId: 'c1', toolName: 'page_text', status: 'done', code: null, inputPreview: '{}', outputPreview: '"x"' } as const;
    expect(JSON.parse(rowsOf([plain]).entries[1]!).tools[0]).not.toHaveProperty('surface');
    expect(decodeRows(rowsOf([plain]))).toMatchObject({ exact: true, entries: [{}, { tools: [plain] }] });
  });

  test('stored-surface-is-rechecked: an older card keeps its original component IDs and preview', () => {
    const view = surfaceFixtureView('call-s');
    const ids = ['score', 'issues', 'explain', 'warnings'];
    const legacy = shownCard('call-s', { ...view, items: view.items.map((item, i) => ({ ...item, id: ids[i] })) });
    const decoded = decodeRows(rowsOf([legacy]));
    expect(decoded.exact).toBe(true);
    expect(decoded.entries[1]!.tools).toStrictEqual([legacy]);
  });

  test('stored-surface-is-rechecked: a tampered surface is dropped, its card and entry stay, and the chat is not exact', () => {
    const tampered: [string, (card: Record<string, unknown>) => void][] = [
      ['markup as an item', (card) => ((card['surface'] as { items: unknown[] }).items.push({ kind: 'html', id: 'x', html: '<img src=x onerror=alert(1)>' }))],
      ['an unknown key', (card) => ((card['surface'] as Record<string, unknown>)['style'] = 'color: red')],
      ['a padded label', (card) => ((card['surface'] as { items: { label?: string }[] }).items[2]!.label = ' Explain the title issue')],
      ['a bidi character', (card) => ((card['surface'] as { items: { label?: string }[] }).items[0]!.label = 'Health‮score')],
      ['no items', (card) => ((card['surface'] as { items: unknown[] }).items = [])],
      ['not an object', (card) => (card['surface'] = 'surface')],
      ['null', (card) => (card['surface'] = null)],
      ['another call id', (card) => ((card['surface'] as Record<string, unknown>)['surfaceId'] = 'call-other')],
      ['over maxViewChars', (card) => (card['surface'] = { ...largestView('call-s'), items: [...largestView('call-s').items, { kind: 'suggestion', id: 'extra', label: 'One more' }] })],
    ];
    for (const [name, change] of tampered) {
      const decoded = decodeRows(tamper([shownCard()], change));
      expect(decoded.exact, name).toBe(false);
      expect(decoded.entries.map((entry) => entry.kind), name).toEqual(['user', 'assistant']);
      expect(decoded.entries[1]!.tools, name).toEqual([{ callId: 'call-s', toolName: 'show_surface', status: 'done', code: null, inputPreview: '{"components":[]}', outputPreview: '{"shown":true}' }]);
    }
  });

  test("stored-surface-is-rechecked: a surface on another tool's card or a card that is not done is dropped", () => {
    const other = decodeRows(tamper([shownCard()], (card) => (card['toolName'] = 'page_text')));
    expect(other.exact).toBe(false);
    expect(other.entries[1]!.tools[0]).not.toHaveProperty('surface');
    expect(other.entries[1]!.tools[0]).toMatchObject({ toolName: 'page_text', status: 'done' });
    for (const status of ['failed', 'denied', 'expired', 'running', 'requested', 'awaiting-approval']) {
      const decoded = decodeRows(tamper([shownCard()], (card) => (card['status'] = status)));
      expect(decoded.exact, status).toBe(false);
      expect(decoded.entries[1]!.tools[0], status).not.toHaveProperty('surface');
      expect(decoded.entries[1]!.tools, status).toHaveLength(1);
    }
  });

  test('stored-reply-keeps-whether-it-finished', () => {
    const done: EntrySnapshot = { kind: 'assistant', text: 'Fix the title first.', tools: [], finished: true };
    const cut: EntrySnapshot = { kind: 'assistant', text: 'The page is', tools: [] };
    const decoded = decodeRows({ messages: [], entries: encodeEntries([done, cut]) });
    expect(decoded).toMatchObject({ exact: true });
    expect(decoded.entries).toEqual([done, cut]);
  });

  test('stored-surface-is-rechecked: the largest entry fits a stored row and is read back exact', () => {
    const views = Array.from({ length: L.maxSurfacesPerTurn }, (_, n) => largestView(`call-s${n}`));
    for (const view of views) {
      expect(JSON.stringify(view).length).toBe(L.maxViewChars);
      expect(AgentSurfaceViewSchema.safeParse(view).success).toBe(true);
    }
    // Every card and preview at its cap, of characters JSON writes as two, and the most surfaces a turn shows.
    const quotes = (n: number) => '"'.repeat(n);
    const tools: ToolCardSnapshot[] = Array.from({ length: MAX_TOOL_CARDS_PER_TURN }, (_, n) =>
      n < views.length
        ? { ...shownCard(`call-s${n}`, views[n]), inputPreview: quotes(TOOL_CARD_INPUT_PREVIEW_CHARS), outputPreview: quotes(TOOL_CARD_OUTPUT_PREVIEW_CHARS) }
        : { callId: `call-${n}`, toolName: 'page_text', status: 'done', code: null, inputPreview: quotes(TOOL_CARD_INPUT_PREVIEW_CHARS), outputPreview: quotes(TOOL_CARD_OUTPUT_PREVIEW_CHARS) },
    );
    const entry: EntrySnapshot = { kind: 'assistant', text: quotes(AGENT_PROTOCOL_LIMITS.maxMessageChars), tools };
    const [row] = encodeEntries([entry]);
    expect(row!.length).toBeLessThanOrEqual(STORED_CHAT_ROW_MAX_CHARS);
    const decoded = decodeRows({ messages: [], entries: [row!] });
    expect(decoded.exact).toBe(true);
    expect(decoded.entries).toEqual([entry]);
  });

  test('stored-surface-is-rechecked: a chat saved and restored through the session draws the same view', async () => {
    const store = createMemoryChatsStore();
    const first = await setupSession({ steps: [{ toolCalls: [{ toolName: 'show_surface', input: SURFACE_FIXTURE_INPUT }] }, { text: ['Here it is.'] }], data: { history: createChatHistory({ store }) } });
    sessions.push(first);
    await first.session.send(null, 'How is this page doing?');
    await first.until((state) => !state.running);
    await vi.waitFor(() => expect(store.heads.size).toBe(1));
    const chatId = first.starts()[0]!.chatId;
    const cards = (state: AgentState) => (state.active?.messages ?? []).flatMap((message) => (message.kind === 'assistant' ? message.tools : []));
    const before = cards(first.session.getState());
    expect(before).toEqual([expect.objectContaining({ toolName: 'show_surface', surface: surfaceFixtureView('e2e-call-1') })]);
    first.stop();

    const history = createChatHistory({ store });
    const second = await setupSession({ steps: [{ text: ['Still fine.'] }], data: { history } });
    sessions.push(second);
    second.session.restore(await history.load());
    expect(second.session.selectChat(chatId)).toBe(true);
    const after = await second.until((state) => cards(state).length > 0);
    expect(cards(after)).toEqual(before);
  });
});
