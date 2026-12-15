// Acceptance: specs/agent-cli.feature.md (cli-route-contract, cli-chat-only)
import { expect, test, vi } from 'vitest';
import { createAgentCheckPort } from '../check-port';
import { AgentSetModelInputSchema } from '@app/specs/agent-ipc.schema';
import { AGENT_PROTOCOL_VERSION, ChatStartMessageSchema, CheckStartMessageSchema } from '@app/specs/agent-protocol.schema';
import { checkModelRequestBody, mainRequestHeaders, routeCredentialSlot } from '@app/specs/agent-proxy.spec';
import { effectiveEffort, reasoningLevels } from '@app/specs/agent-reasoning.spec';
import { DEFAULT_MODEL_ID, isAllowedModelRequest, MODEL_REQUESTS, MODEL_ROUTES, routeModelId } from '@app/specs/agent-tools.spec';
import { createAgentSettings } from '../settings';
import { createMemoryFs } from './fakes';

test.each(['claude-code', 'antigravity', 'pi'] as const)('cli-route-contract (%s)', async (route) => {
  const pair = { route, modelId: `${route}/default` } as const;
  expect(AGENT_PROTOCOL_VERSION).toBe(13);
  expect(MODEL_ROUTES).toContain(route);
  expect(AgentSetModelInputSchema.parse(pair)).toEqual(pair);
  expect(routeModelId(route, pair.modelId)).toBe('default');
  expect(routeCredentialSlot(route)).toBeNull();
  expect(MODEL_REQUESTS[route]).toEqual([]);
  expect(isAllowedModelRequest(route, 'POST', `app://agent-cli/${route}`)).toBe(false);
  expect(mainRequestHeaders(route, 'secret')).toEqual([]);
  expect(checkModelRequestBody(route, pair.modelId, '{"model":"default","prompt":"test"}').ok).toBe(false);
  expect(reasoningLevels(pair.modelId, [])).toEqual(['auto']);
  for (const other of MODEL_ROUTES) {
    if (other !== route) expect(AgentSetModelInputSchema.safeParse({ ...pair, route: other }).success).toBe(false);
  }
  for (const modelId of [DEFAULT_MODEL_ID, 'chatgpt/gpt-5', `${route}/--help`, 'default', '/usr/bin/pi']) {
    expect(AgentSetModelInputSchema.safeParse({ route, modelId }).success).toBe(false);
  }
  const deps = { fs: createMemoryFs().fs, file: '/user-data/agent-settings.json' };
  const settings = createAgentSettings(deps);
  expect(await settings.set({ ...pair, reasoningEffort: 'high' })).toBe(true);
  expect(await settings.set({ route: 'gateway' })).toBe(false);
  const restored = createAgentSettings(deps);
  await restored.load();
  expect(restored.current()).toEqual({ ...pair, reasoningEffort: 'high' });
  expect(effectiveEffort(restored.current(), [])).toBe('auto');
});

test('cli-chat-only: reject CLI route and model ids in check.start', () => {
  const check = { type: 'check.start', checkId: 'check', systemPrompt: 'system', input: 'test', route: 'gateway', modelId: DEFAULT_MODEL_ID };
  expect(CheckStartMessageSchema.safeParse(check).success).toBe(true);
  expect(CheckStartMessageSchema.safeParse({ ...check, route: 'pi' }).success).toBe(false);
  expect(CheckStartMessageSchema.safeParse({ ...check, modelId: 'pi/default' }).success).toBe(false);
});

test('cli-chat-only: a ChatGPT login cannot make a CLI eligible for AI checks', async () => {
  const ready = vi.fn(() => true);
  const hasKey = vi.fn(async () => true);
  const off = () => () => undefined;
  const port = createAgentCheckPort({
    host: { startCheck: () => false, stopCheck: () => false, onCheck: off, onChat: off, activeChats: () => [] },
    settings: { load: async () => undefined, current: () => ({ route: 'antigravity', modelId: 'antigravity/default' }), onChange: off },
    credentials: { hasKey },
    chatgpt: { ready, onChange: off },
    start: async () => false,
    onKeysChange: off,
  });
  expect(await port.model()).toBeNull();
  expect(ready).not.toHaveBeenCalled();
  expect(hasKey).not.toHaveBeenCalled();
});

test('cli-route-contract: a chat cannot mix providers or override CLI defaults', () => {
  const start = { type: 'chat.start', chatId: 'chat', systemPrompt: '', messages: [{ role: 'user', content: 'Test' }], allowedTools: [], mcpTools: [], route: 'pi', modelId: 'pi/default', reasoningEffort: 'auto' };
  expect(ChatStartMessageSchema.safeParse(start).success).toBe(true);
  for (const changes of [{ route: 'gateway' }, { modelId: 'claude-code/default' }, { modelId: DEFAULT_MODEL_ID }, { reasoningEffort: 'high' }]) {
    expect(ChatStartMessageSchema.safeParse({ ...start, ...changes }).success).toBe(false);
  }
});
