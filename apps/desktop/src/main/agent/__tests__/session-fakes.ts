// Fakes for the session manager's tests (no Electron, no network): the real host, key store,
// settings, grants and approval broker from `createAgent`, over a fake utility process that runs
// the real runtime in this process with the e2e seam's scripted model, and a scripted tool runner.
import { pageRefOf } from '@app/specs/page-ref.spec';
import { skillTabPage } from '../tab-page';
import type { AiSearchContext } from '@app/specs/ai-search.spec';
import { vi } from 'vitest';
import type { SkillRegistry } from '@app/ai-skills/skills';
import { createScriptedModelFactory, startRuntime, type RuntimePort } from '@app/agent-runtime';
import { AgentE2eScriptSchema } from '@app/specs/agent-e2e-script.schema';
import type { MainToRuntimeMessage } from '@app/specs/agent-protocol.schema';
import type { AgentState } from '@app/specs/agent-session.spec';
import { createDefaultAgentEntitlements, type AgentEntitlements } from '../entitlements';
import { createAgent, type CreateAgentDeps } from '../index';
import type { McpManager } from '../mcp';
import { createAgentSession, type AgentSessionDeps } from '../session';
import { createAttachedTabs } from '../tools/attached-tabs';
import { createFakeRunner } from './approval-fakes';
import { createFakeChannel, createFakeFork, createFakeSafeStorage, createMemoryFs, type FakePort } from './fakes';

export const KEY = 'gw-secret-key-0123456789abcdef-SESSIONTEST';
export const TAB = 4;

/** A run of the session over the real agent; `steps` is the e2e script the runtime's model plays. */
export async function setupSession(
  options: {
    steps?: unknown[];
    key?: boolean;
    /** With a fake CLI, exercise the real runtime model adapter and proxy. */
    runCli?: CreateAgentDeps['runCli'];
    cliAvailable?: AgentSessionDeps['cliAvailable'];
    confirmAntigravity?: AgentSessionDeps['confirmAntigravity'];
    scripted?: boolean;
    entitlements?: AgentEntitlements;
    outcomes?: Parameters<typeof createFakeRunner>[0];
    tabUrl?: string | null;
    tabTitle?: string | null;
    skills?: SkillRegistry;
    /** Task 9's stored chats, skills editor and dialogs; Phase 8 Task 6's skill files. */
    data?: Pick<AgentSessionDeps, 'history' | 'userSkills' | 'confirmDeleteAllChats' | 'confirmRetentionChange' | 'exportChat' | 'skillFiles'>;
    now?: () => number;
    /** Task 10's MCP servers (the real manager over the fake server, in `mcp-session.test.ts`). */
    mcp?: McpManager;
    /** The ChatGPT plan route as the session sees it (`session-chatgpt.test.ts`); default: none. */
    chatgpt?: AgentSessionDeps['chatgpt'];
    /** Spends a window's live user gesture (the ChatGPT sign-in); default: none. */
    consumeGesture?: AgentSessionDeps['consumeGesture'];
    /** Phase 11 Task 9: other open tabs (mutable), attachable to chats; default: no attached-tabs port. */
    otherTabs?: { id: number; url: string; title: string }[];
    /** Phase 12 Task 8: the AI search context the broker completes `run_ai_search` from; default: none. */
    aiSearchContext?: () => AiSearchContext | Promise<AiSearchContext>;
  } = {},
) {
  const memory = createMemoryFs();
  const safe = createFakeSafeStorage();
  const runner = createFakeRunner(options.outcomes);
  const tab = { url: options.tabUrl === undefined ? 'https://shop.example.com/tea' : options.tabUrl, title: options.tabTitle === undefined ? 'Green tea' : options.tabTitle };
  const script = AgentE2eScriptSchema.parse({ steps: options.steps ?? [{ text: ['Hello.'] }] });
  const logs: string[] = [];
  /** The latest runtime's side of its port (a test can post as the runtime would). */
  let runtimeSide: RuntimePort | null = null;
  const forks = createFakeFork((child) => {
    child.onPort = (port: FakePort) => {
      const runtimePort: RuntimePort = { post: (message) => port.postMessage(message), onMessage: (listener) => port.on('message', (event: { data: unknown }) => listener(event.data)) };
      runtimeSide = runtimePort;
      startRuntime(runtimePort, { ...(options.runCli ? {} : { modelFactory: createScriptedModelFactory(script) }), lockdown: { removed: ['fetch', 'WebSocket', 'EventSource'], failed: [], permissionModel: false } });
    };
  });
  const entitlements = options.entitlements ?? createDefaultAgentEntitlements();
  const others = options.otherTabs;
  const tabUrlOf = (tabId: number): string | null => (tabId === TAB ? tab.url : (others?.find((other) => other.id === tabId)?.url ?? null));
  const attachedTabs =
    others === undefined ? undefined : createAttachedTabs({ tabs: () => [{ id: TAB, url: tab.url ?? '', title: tab.title ?? '' }, ...others], tabUrl: tabUrlOf });
  const agent = createAgent({
    electron: {
      utilityProcess: { fork: forks.fork },
      MessageChannelMain: class {
        readonly port1: FakePort;
        readonly port2: FakePort;
        constructor() {
          const channel = createFakeChannel();
          this.port1 = channel.port1;
          this.port2 = channel.port2;
        }
      },
      safeStorage: safe.storage,
      session: {
        fromPartition: () => ({
          fetch: async () => {
            throw new Error('no model request in these tests');
          },
        }),
      },
    },
    ...(options.runCli ? { runCli: options.runCli } : {}),
    userData: '/user-data',
    buildDir: '/app/.vite/build',
    packaged: true,
    fs: memory.fs,
    platform: 'linux',
    entitlements,
    toolRunner: runner.runner,
    ...(options.mcp ? { mcp: options.mcp } : {}),
    tabUrl: tabUrlOf,
    ...(attachedTabs ? { attachedTabs } : {}),
    ...(options.aiSearchContext ? { aiSearchContext: options.aiSearchContext } : {}),
    log: (line) => logs.push(line),
  });
  if (options.key !== false) await agent.credentials.setKey('gateway', KEY);
  const sent: MainToRuntimeMessage[] = [];
  const send = agent.host.send.bind(agent.host);
  agent.host.send = (message) => {
    sent.push(structuredClone(message));
    return send(message);
  };
  let ids = 0;
  const session = createAgentSession({
    host: agent.host,
    ...(options.cliAvailable ? { cliAvailable: options.cliAvailable } : {}),
    ...(options.confirmAntigravity ? { confirmAntigravity: options.confirmAntigravity } : {}),
    approvals: agent.approvals,
    credentials: agent.credentials,
    settings: agent.settings,
    entitlements,
    grants: agent.grants,
    start: () => agent.start(),
    activeTabId: () => TAB,
    // As main answers it: a tab without a page is an empty one, before its first document.
    tabPage: (tabId) => skillTabPage(tabId, [{ id: TAB, url: tab.url ?? '', documentSeq: tab.url === null ? 0 : 1 }], tab.url === null ? null : { url: tab.url, title: tab.title ?? '' }),
    ...(options.skills ? { skills: options.skills } : {}),
    ...(options.data ?? {}),
    ...(options.now ? { now: options.now } : {}),
    scripted: options.scripted === true,
    ...(options.mcp ? { mcp: options.mcp } : {}),
    ...(options.chatgpt ? { chatgpt: options.chatgpt } : {}),
    ...(options.consumeGesture ? { consumeGesture: options.consumeGesture } : {}),
    ...(attachedTabs ? { attachedTabs } : {}),
    randomId: () => `00000000-0000-4000-8000-${String((ids += 1)).padStart(12, '0')}`,
    log: (line) => logs.push(line),
  });
  await session.refreshSetup();
  /** Every state the session published (each `watch` answer), as JSON. */
  const seen: string[] = [];
  let watching = true;
  void (async () => {
    let version = 0;
    while (watching) {
      const next: AgentState = await session.watch(version);
      seen.push(JSON.stringify(next));
      version = next.version;
    }
  })();
  const until = (check: (state: AgentState) => boolean, timeout = 3000) =>
    vi.waitFor(
      () => {
        const state = session.getState();
        if (!check(state)) throw new Error('not yet');
        return state;
      },
      { timeout, interval: 2 },
    );
  const starts = () => sent.filter((message): message is Extract<MainToRuntimeMessage, { type: 'chat.start' }> => message.type === 'chat.start');
  return {
    agent,
    session,
    runner,
    tab,
    /** The chat's page as the chrome names it when a skill is run on it. */
    page: () => pageRefOf({ id: TAB, documentSeq: tab.url === null ? 0 : 1, url: tab.url ?? '' }),
    forks,
    logs,
    sent,
    seen,
    starts,
    until,
    /** Posts `message` to main as the runtime (a forged or misbehaving runtime). */
    asRuntime(message: unknown) {
      if (runtimeSide === null) throw new Error('no runtime yet');
      runtimeSide.post(message as Parameters<RuntimePort['post']>[0]);
    },
    stop() {
      watching = false;
      session.dispose();
      agent.dispose();
    },
  };
}
